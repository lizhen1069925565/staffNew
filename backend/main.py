"""V-Staffl Backend Main App"""
from pathlib import Path
import logging
import logging.handlers
import sys

# ══════════════════════════════════════════════
#  日志配置：终端 + 固定文件路径（打包/开发一致）
#  打包后 __file__ 指向临时 _MEIPASS，不再依赖它定位日志路径。
#  日志统一写入 %APPDATA%/V-Staff Studio/logs/，用户可随时查看。
# ══════════════════════════════════════════════
import os as _os_log
_LOG_DIR = Path(_os_log.environ.get("APPDATA", str(Path.home()))) / "V-Staff Studio" / "logs"
_LOG_DIR.mkdir(parents=True, exist_ok=True)
_LOG_FILE = _LOG_DIR / "server.log"
_LOG_FORMAT = "%(asctime)s [%(levelname)s] %(message)s"

logging.basicConfig(
    level=logging.INFO,
    format=_LOG_FORMAT,
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.handlers.RotatingFileHandler(
            _LOG_FILE, maxBytes=10 * 1024 * 1024, backupCount=3, encoding="utf-8"
        ),
    ],
)

# 确保 uvicorn 和 httpx 的日志也走统一配置
for _log_name in ("uvicorn", "uvicorn.access", "uvicorn.error", "httpx"):
    _log = logging.getLogger(_log_name)
    _log.handlers.clear()
    _log.addHandler(logging.StreamHandler(sys.stdout))
    _log.addHandler(logging.handlers.RotatingFileHandler(
        _LOG_FILE, maxBytes=10 * 1024 * 1024, backupCount=3, encoding="utf-8"
    ))
    _log.setLevel(logging.INFO)

print(f"[main] 日志文件: {_LOG_FILE}")

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from contextlib import asynccontextmanager
from pathlib import Path
import asyncio

from routers import auth
from routers import admin
from routers import channel
from routers import hermes
from routers import local
from routers import onlyoffice
from routers import quests
from routers import skills
from routers import templates
from routers import uploads
from routers import wechat
from routers import wechat_login
from routers import workspaces
from routers import model_config
import hermes_manager
from modify_backend import deep_research
import modify_backend  # ★ 注册 hermes_approval / hermes_auth 等路由补丁
modify_backend.apply()
from config import set_current_user_id


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ★ 启动时确保默认 admin 用户工作区存在
    from config import WORKSPACES_ROOT, DEFAULT_WS
    admin_ws = WORKSPACES_ROOT / "admin" / DEFAULT_WS
    try:
        admin_ws.mkdir(parents=True, exist_ok=True)
        # 确保 skills 目录也存在
        (WORKSPACES_ROOT / "admin" / DEFAULT_WS / "skills").mkdir(parents=True, exist_ok=True)
        print(f"[startup] 默认用户工作区已就绪: {admin_ws}")
        try:
            from user_config import ensure_user_hermes
            admin_cfg = await ensure_user_hermes("admin", force_manager=True)
            admin_base = ((admin_cfg.get("hermes") or {}).get("base") or "")
            print(f"[startup] 默认 admin Hermes 已就绪: {admin_base}")
        except Exception as e:
            print(f"[startup] WARNING: 初始化默认 admin Hermes 失败: {e}")
    except Exception as e:
        print(f"[startup] WARNING: 创建默认用户工作区失败: {e}")

    # 启动时初始化 iLink 状态并启动长轮询
    # （延迟5秒等 Hermes gateway 先就绪）
    async def delayed_start():
        await asyncio.sleep(5)
        wechat.start_ilink_poll()
    asyncio.create_task(delayed_start())

    # 启动时将默认工作区的 skills 路径同步到 Hermes
    async def sync_default_skills_configs():
        from config import WORKSPACES_ROOT, DEFAULT_WS
        from routers.hermes import sync_skills_config_to_hermes
        await asyncio.sleep(10)  # 等 Hermes API 完全就绪
        if WORKSPACES_ROOT.exists():
            for user_dir in WORKSPACES_ROOT.iterdir():
                if user_dir.is_dir():
                    user_id = user_dir.name
                    print(f"[startup] syncing skills config for user={user_id}, ws={DEFAULT_WS}")
                    await sync_skills_config_to_hermes(user_id, DEFAULT_WS)
    asyncio.create_task(sync_default_skills_configs())

    yield
    # 关闭时停止 iLink 长轮询
    wechat.stop_ilink_poll()


app = FastAPI(title="V-Staffl Backend", version="0.1.0", lifespan=lifespan)

# ★ 用户标识中间件：从多种途径识别当前用户，确保转发接口能路由到用户自身的 Hermes
#    优先级：X-User-ID header > X-Hermes-Session-Key 解析 > request.state > anonymous
@app.middleware("http")
async def user_id_middleware(request: Request, call_next):
    user_id = (request.headers.get("x-user-id") or "").strip().lower()

    # 尝试从 X-Hermes-Session-Key 提取用户（格式 vstaff-user-{user}-{rand}）
    if not user_id or user_id == "anonymous":
        for _h in ("x-hermes-session-key", "x-hermes-session-id"):
            _val = (request.headers.get(_h) or "").strip()
            if _val.startswith("vstaff-user-"):
                _extracted = _val[len("vstaff-user-"):].split("-")[0]
                if _extracted:
                    user_id = _extracted
                    break

    if not user_id or user_id == "anonymous":
        user_id = "anonymous"

    request.state.user_id = user_id
    set_current_user_id(user_id)  # 注入到 contextvars，供 workspaces / hermes 转发等模块使用
    response = await call_next(request)
    # 暴露 X-User-ID 给前端
    response.headers["Access-Control-Expose-Headers"] = "X-User-ID"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(hermes_manager.router)
app.include_router(channel.router)
app.include_router(hermes.router)
app.include_router(local.router)
app.include_router(onlyoffice.router)
app.include_router(quests.router)
app.include_router(skills.router)
app.include_router(templates.router)
app.include_router(uploads.router)
app.include_router(wechat.router)
app.include_router(wechat_login.router)
app.include_router(workspaces.router)
app.include_router(deep_research.router)
app.include_router(model_config.router)


# ══════════════════════════════════════════════
#  全局异常处理：捕获所有未处理异常并记录到日志
# ══════════════════════════════════════════════
from fastapi.responses import JSONResponse as _JSONResponse

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger = logging.getLogger("v-staffl")
    logger.error(f"[global_exception] {request.method} {request.url.path} → {exc}", exc_info=True)
    return _JSONResponse(
        status_code=500,
        content={"detail": f"Internal Server Error: {exc}"},
    )


@app.get("/api/health")
async def health():
    return {"status": "ok"}


# ══════════════════════════════════════════════
#  前端静态文件托管（生产模式，vite build 后生效）
# ══════════════════════════════════════════════
# 自动探测 dist 目录：PyInstaller 打包 > Docker > 本地开发
_DIST_CANDIDATES = [
    Path(getattr(sys, '_MEIPASS', '')) / "dist",       # PyInstaller 单文件打包
    Path(__file__).resolve().parent / "dist",          # Docker: /app/backend/dist/
    Path(__file__).resolve().parent.parent / "dist",   # Local: 项目根/dist/
]
_DIST_DIR = None
for d in _DIST_CANDIDATES:
    if (d / "index.html").exists():
        _DIST_DIR = d
        break
DIST_DIR = _DIST_DIR or Path("/tmp/v-staff-dist")  # 兜底

if DIST_DIR.exists() and DIST_DIR.is_dir() and (DIST_DIR / "index.html").exists():
    # 挂载 assets 等静态资源
    app.mount("/assets", StaticFiles(directory=DIST_DIR / "assets"), name="static-assets")

    @app.get("/")
    async def serve_root():
        return FileResponse(DIST_DIR / "index.html")

    # SPA fallback：所有非 /api 和非 /ws 的 GET 请求返回 index.html
    @app.get("/{full_path:path}")
    async def serve_spa(request: Request, full_path: str):
        """SPA fallback — 非文件、非 API 请求均返回 index.html"""
        # 如果请求的是 dist 中实际存在的文件（如 favicon.ico），直接返回
        file_path = DIST_DIR / full_path
        if file_path.exists() and file_path.is_file():
            return FileResponse(file_path)
        # 否则返回 index.html（让前端路由处理）
        return FileResponse(DIST_DIR / "index.html")

    print(f"[static] Serving frontend from {DIST_DIR}")
else:
    print(f"[static] No dist/ found at candidates: {_DIST_CANDIDATES}, sys._MEIPASS={getattr(sys, '_MEIPASS', 'N/A')}, running in API-only mode")


if __name__ == "__main__":
    import uvicorn
    import os as _os
    _port = int(_os.environ.get("PORT", "8600"))
    # PyInstaller 打包后需直接传 app 对象而非字符串 "main:app"
    uvicorn.run(app, host="0.0.0.0", port=_port, reload=False, reload_excludes=["*.log", "server.log", "logout-*", "data/*", "__pycache__/*"])
