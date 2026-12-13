from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hashlib
import ipaddress
import os
import socket
from urllib.parse import urljoin, urlparse

import aiosqlite
from bs4 import BeautifulSoup, Comment
from fastapi import FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
import httpx
from pydantic import BaseModel, ConfigDict, HttpUrl
import trafilatura

DB_PATH = os.environ.get("OPINIONS_DB_PATH", "opinions_articles.db")

CHROME_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

ALLOWED_TAGS: frozenset[str] = frozenset(
    {"p", "h2", "h3", "blockquote", "img", "strong", "em", "ul", "ol", "li"}
)
NOISE_TAGS: tuple[str, ...] = (
    "script",
    "style",
    "iframe",
    "noscript",
    "svg",
    "canvas",
    "nav",
    "header",
    "footer",
    "aside",
    "form",
)


class ExtractRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    url: HttpUrl


class ArticleListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    url_hash: str
    source_url: str
    title: str
    author: str
    publish_date: str
    summary: str
    created_at: str


class ArticleDetail(ArticleListItem):
    clean_html: str


def _is_disallowed_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


async def _ensure_public_url(raw_url: str) -> str:
    parsed = urlparse(raw_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid URL scheme or hostname.",
        )
    if parsed.username or parsed.password:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Credentials in URL are not allowed.",
        )

    hostname = parsed.hostname.lower()
    if hostname in {"localhost"} or hostname.endswith((".local", ".internal")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target host is not publicly routable.",
        )

    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(hostname, None, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"DNS resolution failed for target host: {exc}",
        ) from exc

    addresses = {info[4][0] for info in infos if info[4]}
    if not addresses or any(_is_disallowed_ip(addr) for addr in addresses):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Blocked non-public IP address target.",
        )
    return raw_url


def _sanitize_clean_html(raw_html: str, base_url: str) -> tuple[str, str]:
    soup = BeautifulSoup(raw_html, "lxml")

    for comment in soup.find_all(string=lambda text: isinstance(text, Comment)):
        comment.extract()

    for tag in soup.find_all(NOISE_TAGS):
        tag.decompose()

    root = soup.body if soup.body else soup

    for el in list(root.find_all(True)):
        if el.name not in ALLOWED_TAGS:
            el.unwrap()
            continue

        if el.name == "img":
            raw_src = str(el.get("src") or "").strip()
            if not raw_src:
                el.decompose()
                continue
            abs_src = urljoin(base_url, raw_src)
            src_parsed = urlparse(abs_src)
            if src_parsed.scheme not in {"http", "https"}:
                el.decompose()
                continue
            alt_text = str(el.get("alt") or "").strip()
            el.attrs = {"src": abs_src}
            if alt_text:
                el.attrs["alt"] = alt_text
        else:
            el.attrs = {}

    for el in list(root.find_all(True)):
        if el.name != "img" and not el.get_text(strip=True) and not el.find("img"):
            el.decompose()

    clean_html = root.decode_contents().strip()
    plain_text = " ".join(root.get_text(separator=" ", strip=True).split())
    summary = plain_text[:120]
    return clean_html, summary


async def fetch_and_clean_article(target_url: str) -> dict[str, str]:
    current_url = await _ensure_public_url(target_url)

    async with httpx.AsyncClient(
        follow_redirects=False,
        timeout=httpx.Timeout(15.0),
        headers={
            "User-Agent": CHROME_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        },
    ) as client:
        resp: httpx.Response | None = None
        for _ in range(5):
            try:
                resp = await client.get(current_url)
            except httpx.HTTPError as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Failed to fetch target article: {exc}",
                ) from exc

            if resp.is_redirect:
                location = resp.headers.get("location")
                if not location:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail="Redirect response missing Location header.",
                    )
                current_url = await _ensure_public_url(urljoin(current_url, location))
                continue
            break

        if resp is None or resp.is_redirect:
            raise HTTPException(
                status_code=status.HTTP_508_LOOP_DETECTED,
                detail="Too many redirects while fetching target article.",
            )
        if resp.status_code >= 400:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Upstream server returned HTTP {resp.status_code}.",
            )

    final_url = current_url

    extracted = trafilatura.bare_extraction(
        resp.text,
        url=final_url,
        output_format="html",
        include_formatting=True,
        include_links=False,
        include_images=True,
        with_metadata=True,
    )

    extracted_html: str | None = None
    title = ""
    author = ""
    publish_date = ""

    if isinstance(extracted, dict):
        extracted_html = extracted.get("body") or extracted.get("raw_text")
        title = str(extracted.get("title") or "").strip()
        author = str(extracted.get("author") or "").strip()
        publish_date = str(extracted.get("date") or "").strip()
    elif extracted is not None:
        extracted_html = getattr(extracted, "body", None) or getattr(extracted, "text", None)
        title = str(getattr(extracted, "title", "") or "").strip()
        author = str(getattr(extracted, "author", "") or "").strip()
        publish_date = str(getattr(extracted, "date", "") or "").strip()

    if not extracted_html:
        extracted_html = trafilatura.extract(
            resp.text,
            url=final_url,
            output_format="html",
            include_formatting=True,
            include_links=False,
            include_images=True,
        )

    if not extracted_html:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Trafilatura could not extract readable article content from the URL.",
        )

    clean_html, summary = _sanitize_clean_html(extracted_html, final_url)
    if not clean_html:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Article body became empty after HTML whitelist sanitization.",
        )

    return {
        "source_url": target_url,
        "title": title or "未命名文章",
        "author": author or "未知作者",
        "publish_date": publish_date or datetime.now(timezone.utc).date().isoformat(),
        "summary": summary,
        "clean_html": clean_html,
    }


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    db = await aiosqlite.connect(DB_PATH)
    db.row_factory = aiosqlite.Row
    await db.execute(
        """
        CREATE TABLE IF NOT EXISTS articles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url_hash TEXT UNIQUE NOT NULL,
            source_url TEXT NOT NULL,
            title TEXT NOT NULL,
            author TEXT NOT NULL,
            publish_date TEXT NOT NULL,
            summary TEXT NOT NULL,
            clean_html TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    await db.commit()
    app.state.db = db
    try:
        yield
    finally:
        await db.close()


app = FastAPI(
    title="观点荟萃 · 文章采集与正文净化服务",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post(
    "/api/articles/extract",
    response_model=ArticleDetail,
    status_code=status.HTTP_201_CREATED,
)
async def extract_article(payload: ExtractRequest, response: Response) -> ArticleDetail:
    db: aiosqlite.Connection = app.state.db
    source_url = str(payload.url)
    url_hash = hashlib.sha256(source_url.encode("utf-8")).hexdigest()

    async with db.execute(
        """
        SELECT id, url_hash, source_url, title, author, publish_date, summary, clean_html, created_at
        FROM articles
        WHERE url_hash = ?
        """,
        (url_hash,),
    ) as cursor:
        existing = await cursor.fetchone()

    if existing is not None:
        response.status_code = status.HTTP_200_OK
        return ArticleDetail(**dict(existing))

    cleaned = await fetch_and_clean_article(source_url)
    created_at = datetime.now(timezone.utc).isoformat()

    cursor = await db.execute(
        """
        INSERT INTO articles (
            url_hash, source_url, title, author, publish_date, summary, clean_html, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            url_hash,
            cleaned["source_url"],
            cleaned["title"],
            cleaned["author"],
            cleaned["publish_date"],
            cleaned["summary"],
            cleaned["clean_html"],
            created_at,
        ),
    )
    await db.commit()
    article_id = cursor.lastrowid

    async with db.execute(
        """
        SELECT id, url_hash, source_url, title, author, publish_date, summary, clean_html, created_at
        FROM articles
        WHERE id = ?
        """,
        (article_id,),
    ) as read_cursor:
        inserted = await read_cursor.fetchone()

    if inserted is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to read inserted article record.",
        )

    return ArticleDetail(**dict(inserted))


@app.get("/api/articles", response_model=list[ArticleListItem])
async def list_articles(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
) -> list[ArticleListItem]:
    db: aiosqlite.Connection = app.state.db
    async with db.execute(
        """
        SELECT id, url_hash, source_url, title, author, publish_date, summary, created_at
        FROM articles
        ORDER BY id DESC
        LIMIT ? OFFSET ?
        """,
        (limit, skip),
    ) as cursor:
        rows = await cursor.fetchall()
    return [ArticleListItem(**dict(row)) for row in rows]


@app.get("/api/articles/{article_id}", response_model=ArticleDetail)
async def get_article_detail(article_id: int) -> ArticleDetail:
    db: aiosqlite.Connection = app.state.db
    async with db.execute(
        """
        SELECT id, url_hash, source_url, title, author, publish_date, summary, clean_html, created_at
        FROM articles
        WHERE id = ?
        """,
        (article_id,),
    ) as cursor:
        row = await cursor.fetchone()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Article {article_id} not found.",
        )
    return ArticleDetail(**dict(row))
