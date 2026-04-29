"""检查消息存储是否有重复"""
import json
msgs = json.load(open("e:/project/v-staff-studio/backend/data/ilink_messages.json", "r", encoding="utf-8"))
print(f"Total messages: {len(msgs)}")
# 按用户消息去重
user_msgs = [m for m in msgs if m["role"] == "user"]
print(f"User messages: {len(user_msgs)}")
for m in user_msgs[-5:]:
    print(f"  [{m['timestamp']}] {m['content']}")

# 检查最近的消息是否有重复
print("\nLast 10 messages:")
for m in msgs[-10:]:
    print(f"  [{m['role']}] {m['content'][:60]} ts={m['timestamp']}")