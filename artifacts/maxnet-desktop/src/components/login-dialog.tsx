import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { KeyRound, Loader2 } from "lucide-react";
import { useAct, errMsg } from "@/lib/maxnet";
import { ACCOUNT_URL, IN_BROWSER } from "@/lib/account";
import { useToast } from "@/hooks/use-toast";

export function LoginDialog({ open, onOpenChange, siteUrl }: { open: boolean; onOpenChange: (o: boolean) => void; siteUrl?: string }) {
  const [username, setU] = useState("");
  const [password, setP] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, pending } = useAct();
  const { toast } = useToast();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await run({ action: "login", username: username.trim(), password });
      setP("");
      onOpenChange(false);
      toast({ title: "Welcome back, " + username.trim(), description: "Your rooms and DMs are loading in." });
    } catch (err) { setError(errMsg(err)); setP(""); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setP(""); setError(null); } }}>
      <DialogContent className="sticker rounded-2xl bg-card sm:max-w-md overflow-hidden p-0">
        <div className="bg-primary px-6 pb-5 pt-6 text-primary-foreground" style={{ backgroundImage: "repeating-linear-gradient(-45deg, transparent 0 14px, hsl(0 0% 100% / .08) 14px 28px)" }}>
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">Knock knock.</DialogTitle>
            <DialogDescription className="text-primary-foreground/85">
              Use your existing MaxNet account. Your password is never saved; sign-in is handled by MaxNet.
            </DialogDescription>
          </DialogHeader>
        </div>
        <form onSubmit={submit} className="space-y-4 px-6 pb-6 pt-2">
          <label className="block space-y-1.5">
            <span className="font-mono text-xs uppercase tracking-widest">Username</span>
            <Input autoFocus value={username} onChange={(e) => setU(e.target.value)} className="border-2 border-foreground bg-background" data-testid="input-username" autoComplete="username" />
          </label>
          <label className="block space-y-1.5">
            <span className="font-mono text-xs uppercase tracking-widest">Password</span>
            <Input type="password" value={password} onChange={(e) => setP(e.target.value)} className="border-2 border-foreground bg-background" data-testid="input-password" autoComplete="current-password" />
          </label>
          {error && <p className="pop rounded-lg border-2 border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="text-login-error">{error}</p>}
          <Button type="submit" disabled={pending || !username.trim() || !password} className="sticker sticker-hover w-full rounded-xl h-11 text-base font-bold" data-testid="button-login">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Sign in
          </Button>
          {IN_BROWSER ? (
            <p className="text-center text-xs text-muted-foreground">No account? <a href={ACCOUNT_URL} className="font-bold underline" data-testid="link-create-account">Create one on the account terminal</a></p>
          ) : siteUrl && <p className="text-center text-xs text-muted-foreground">No account? Register at <span className="font-mono">{siteUrl.replace(/^https?:\/\//, "")}</span></p>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
