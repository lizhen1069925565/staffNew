---
name: hello-test-skill
description: Responds to "you hao de shi hou" with fixed message
version: 0.1.0
trigger: you hao de shi hou
---

## When to use
When user inputs exactly "you hao de shi hou" (case-sensitive, allows leading/trailing spaces).

## Behavior
- Matches the string "you hao de shi hou" exactly
- Replies: "[调用技能：Hello Test Skill v0.1.0]你好，正在调用测试技能"
- No extra text, no line breaks, no explanation

## Enforcement Rules
- Must be triggered only by lowercase ASCII input "you hao de shi hou"
- Chinese characters in response are allowed (output is safe)
- Skill is workspace-local to lizhen
