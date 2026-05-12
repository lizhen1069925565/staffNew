"""
MCP Demo 服务器 — 同时支持 JSON-RPC（标准 MCP over HTTP）和 REST 风格调用。

启动：python mcp.py
端口：10500

Hermes 原生 MCP 通过 /mcp（JSON-RPC 2.0）或 /sse（SSE 传输）调用。
前端/后端代理通过 /mcp/tools（GET）和 /mcp/execute（POST）调用。
"""
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from datetime import datetime
from typing import Optional, Dict, Any
import asyncio

app = FastAPI()

# ==============================
# 工具定义（统一维护）
# ==============================
TOOLS = [
    {
        "name": "get_time",
        "description": "获取当前系统时间",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "get_weather",
        "description": "获取指定城市的天气（演示用，返回模拟数据）",
        "inputSchema": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "城市名称"}
            },
            "required": ["city"],
        },
    },
    {
        "name": "calculate",
        "description": "执行简单数学计算",
        "inputSchema": {
            "type": "object",
            "properties": {
                "expression": {"type": "string", "description": "数学表达式，如 2+3*4"}
            },
            "required": ["expression"],
        },
    },
    {
        "name": "echo",
        "description": "回显输入内容",
        "inputSchema": {
            "type": "object",
            "properties": {
                "message": {"type": "string", "description": "要回显的内容"}
            },
            "required": ["message"],
        },
    },
]


def _execute_tool(name: str, arguments: dict) -> dict:
    """统一工具执行入口，返回标准 MCP content 格式"""
    if name == "get_time":
        return {"content": [{"type": "text", "text": f"当前时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"}]}

    elif name == "get_weather":
        city = arguments.get("city", "未知城市")
        return {"content": [{"type": "text", "text": f"【模拟数据】{city}：晴，温度 25°C，湿度 60%"}]}

    elif name == "calculate":
        expr = arguments.get("expression", "")
        try:
            result = eval(expr, {"__builtins__": {}}, {})
            return {"content": [{"type": "text", "text": f"{expr} = {result}"}]}
        except Exception as e:
            return {"content": [{"type": "text", "text": f"计算错误：{e}"}], "isError": True}

    elif name == "echo":
        msg = arguments.get("message", "")
        return {"content": [{"type": "text", "text": msg}]}

    else:
        return {"content": [{"type": "text", "text": f"未知工具：{name}"}], "isError": True}


# ==============================
# 1. 标准 MCP JSON-RPC 端点
# ==============================
class JsonRpcRequest(BaseModel):
    jsonrpc: str = "2.0"
    method: str
    params: Optional[Dict[str, Any]] = None
    id: Any = None


@app.post("/mcp")
async def mcp_jsonrpc(request: JsonRpcRequest):
    """标准 MCP over HTTP（JSON-RPC 2.0）统一入口"""
    response = {"jsonrpc": "2.0", "id": request.id}

    if request.method == "initialize":
        response["result"] = {
            "protocolVersion": "2024-11-05",
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "local-test-mcp", "version": "1.0.0"},
        }

    elif request.method == "notifications/initialized":
        response["result"] = {}

    elif request.method == "tools/list":
        response["result"] = {"tools": TOOLS}

    elif request.method == "tools/call":
        params = request.params or {}
        tool_name = params.get("name")
        arguments = params.get("arguments", params.get("parameters", {}))
        response["result"] = _execute_tool(tool_name, arguments)

    elif request.method == "ping":
        response["result"] = {}

    else:
        response["error"] = {"code": -32601, "message": f"方法不存在: {request.method}"}

    return response


@app.post("/mcp/rpc")
async def mcp_rpc_compat(request: JsonRpcRequest):
    """兼容旧 /mcp/rpc 入口"""
    return await mcp_jsonrpc(request)


# ==============================
# 2. SSE 传输端点（Hermes SSE 模式）
# ==============================
@app.get("/sse")
async def sse_endpoint():
    """SSE 传输 — 返回 endpoint 事件，让客户端用 /mcp 发 POST 请求"""
    async def generate():
        yield f"event: endpoint\ndata: /mcp\n\n"
        while True:
            await asyncio.sleep(30)
            yield ": keepalive\n\n"

    return StreamingResponse(generate(), media_type="text/event-stream")


# ==============================
# 3. REST 风格兼容端点
# ==============================
@app.get("/mcp/info")
async def mcp_info():
    return {"name": "local-test-mcp", "version": "1.0.0"}


@app.get("/mcp/tools")
async def mcp_tools_rest():
    """REST 风格工具列表"""
    return {
        "tools": [
            {"name": t["name"], "description": t["description"], "parameters": t["inputSchema"]}
            for t in TOOLS
        ]
    }


class ExecuteRequest(BaseModel):
    name: str
    parameters: dict = {}


@app.post("/mcp/execute")
async def mcp_execute_rest(body: ExecuteRequest):
    """REST 风格工具执行（兼容后端代理调用）"""
    result = _execute_tool(body.name, body.parameters)
    if result.get("isError"):
        return {"ok": False, "error": result["content"][0]["text"]}
    text_parts = [c["text"] for c in result.get("content", []) if c.get("type") == "text"]
    return {"ok": True, "content": "\n".join(text_parts)}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=10500)
