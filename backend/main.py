"""V-Staffl Backend Main App"""
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import asyncio

from routers import auth
from routers import channel
from routers import hermes
from routers import local
from routers import onlyoffice
from routers import quests
from routers import skills
from routers import templates
from routers import uploads
from routers import wechat
from routers import workspaces


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 启动时初始化 iLink 状态并启动长轮询
    # （延迟5秒等 Hermes gateway 先就绪）
    async def delayed_start():
        await asyncio.sleep(5)
        wechat.start_ilink_poll()
    asyncio.create_task(delayed_start())
    yield
    # 关闭时停止 iLink 长轮询
    wechat.stop_ilink_poll()


app = FastAPI(title="V-Staffl Backend", version="0.1.0", lifespan=lifespan)

# ★ 用户标识中间件：从 X-User-ID header 读取当前用户
@app.middleware("http")
async def user_id_middleware(request: Request, call_next):
    request.state.user_id = request.headers.get("x-user-id", "anonymous")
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
app.include_router(channel.router)
app.include_router(hermes.router)
app.include_router(local.router)
app.include_router(onlyoffice.router)
app.include_router(quests.router)
app.include_router(skills.router)
app.include_router(templates.router)
app.include_router(uploads.router)
app.include_router(wechat.router)
app.include_router(workspaces.router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

