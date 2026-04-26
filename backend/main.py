"""Quill Backend Main App"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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

app = FastAPI(title="Quill Backend", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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

