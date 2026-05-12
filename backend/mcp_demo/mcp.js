// mcp-server.js
const { MCPServer } = require('@modelcontextprotocol/sdk');
const fetch = require('node-fetch');

const server = new MCPServer({
  name: 'my-api',
  version: '1.0.0',
  tools: [{
    name: 'get_weather',
    description: '获取城市天气',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city']
    }
  }]
});

server.on('tool_call', async ({ name, parameters }) => {
  if (name === 'get_weather') {
    const res = await fetch(`https://api.example.com/weather?city=${parameters.city}`);
    return { content: await res.json() };
  }
});

server.listen(3000);