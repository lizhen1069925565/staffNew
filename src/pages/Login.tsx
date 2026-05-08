import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { setCurrentUser } from "@/lib/api";
import { loginRequest as login } from "@/features/auth/login";

export default function LoginPage({ onLogin }: { onLogin: (user: string) => void }) {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = username.trim().toLowerCase();
    if (!name || !/^[a-z0-9]+$/.test(name)) {
      toast.error("用户名只能包含小写字母和数字");
      return;
    }
    setLoading(true);
    try {
      const result = await login(name);
      setCurrentUser(result.username);
      toast.success("登录成功", { description: `Hermes profile: ${result.profile_created ? "新创建" : "已存在"}` });
      onLogin(result.username);
    } catch (err: any) {
      toast.error("登录失败", { description: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      <div className="w-full max-w-sm p-8 rounded-2xl bg-slate-950 border border-slate-800 shadow-2xl">
        <h1 className="text-2xl font-bold text-white mb-2">V-Staffl</h1>
        <p className="text-slate-400 text-sm mb-6">请输入用户名登录，系统将自动创建 Hermes profile</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="username" className="text-slate-300">用户名</Label>
            <Input
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="例如: lizhen"
              className="mt-1 bg-slate-900 border-slate-700 text-white"
              autoFocus
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "登录中..." : "登录"}
          </Button>
        </form>
      </div>
    </div>
  );
}
