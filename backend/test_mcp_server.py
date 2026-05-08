"""快速测试 MCP Server — REST 风格

运行: python test_mcp_server.py
监听: http://127.0.0.1:10500
端点:
  GET  /mcp/info          → 服务器信息
  GET  /mcp/tools         → 工具列表
  POST /mcp/execute       → 执行工具
"""
from fastapi import FastAPI
from datetime import datetime
import uvicorn

app = FastAPI(title="Test MCP Server")

TOOLS = [
    {
        "name": "get_time",
        "description": "获取当前系统时间",
        "parameters": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "get_weather",
        "description": "获取指定城市的天气（演示用，返回模拟数据）",
        "parameters": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "城市名称，如北京、上海"},
            },
            "required": ["city"],
        },
    },
    {
        "name": "calculate",
        "description": "执行简单数学计算",
        "parameters": {
            "type": "object",
            "properties": {
                "expression": {"type": "string", "description": "数学表达式，如 1+2*3 或 (100-50)/2"},
            },
            "required": ["expression"],
        },
    },
    {
        "name": "echo",
        "description": "回显输入内容",
        "parameters": {
            "type": "object",
            "properties": {
                "message": {"type": "string", "description": "要回显的内容"},
            },
            "required": ["message"],
        },
    },
]


@app.get("/mcp/info")
def mcp_info():
    return {"name": "test-mcp-server", "version": "1.0.0"}


@app.get("/mcp/tools")
def mcp_tools():
    return {"tools": TOOLS}


@app.post("/mcp/execute")
def mcp_execute(body: dict):
    name = body.get("name", "")
    params = body.get("parameters", {})

    if name == "get_time":
        return {"content": f"当前时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"}

    elif name == "get_weather":
        city = params.get("city", "未知城市")
        return {"content": f"【模拟天气】{city} 今日晴，气温 22°C，湿度 45%，风速 3 级。"}

    elif name == "calculate":
        expr = params.get("expression", "")
        try:
            # 安全 eval：只允许数字和运算符
            safe_chars = set("0123456789+-*/.() ")
            if not all(c in safe_chars for c in expr):
                raise ValueError("表达式包含非法字符")
            result = eval(expr)
            return {"content": f"{expr} = {result}"}
        except Exception as e:
            return {"content": f"计算失败：{e}"}

    elif name == "echo":
        msg = params.get("message", "")
        return {"content": f"Echo: {msg}"}

    return {"content": f"未知工具: {name}"}


if __name__ == "__main__":
    print("启动测试 MCP Server: http://127.0.0.1:10500")
    print("可用工具: get_time, get_weather, calculate, echo")
    uvicorn.run(app, host="127.0.0.1", port=10500)
