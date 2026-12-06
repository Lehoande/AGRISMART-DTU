"use client";
import { deferEffect } from "@/lib/defer-effect";
import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Lock, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { changePassword, disableTwoFactor, enableTwoFactor, getTwoFactorStatus, setupTwoFactor, getWebPhoneStatus, requestWebPhoneOtp, confirmWebPhoneOtp, type WebPhoneStatus } from "@/lib/api-client";

export function SecuritySettings() {
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; qr_code: string; expires_in_minutes: number } | null>(null);
  const [code, setCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => { getTwoFactorStatus().then((result) => setTwoFactorEnabled(result.enabled)).catch(() => {}); }, []);

  const submitPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) { toast({ title: "Mật khẩu xác nhận không khớp", variant: "destructive" }); return; }
    setLoading(true);
    try {
      const result = await changePassword({ current_password: currentPassword, new_password: newPassword });
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      toast({ title: result.message });
    } catch (error) { toast({ title: "Không đổi được mật khẩu", description: error instanceof Error ? error.message : "Vui lòng thử lại.", variant: "destructive" }); }
    finally { setLoading(false); }
  };

  const startSetup = async () => {
    setLoading(true);
    try { setSetup(await setupTwoFactor()); setCode(""); }
    catch (error) { toast({ title: "Không tạo được mã thiết lập", description: error instanceof Error ? error.message : "Vui lòng thử lại.", variant: "destructive" }); }
    finally { setLoading(false); }
  };

  const confirmSetup = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setLoading(true);
    try {
      const result = await enableTwoFactor(code);
      setTwoFactorEnabled(result.enabled); setSetup(null); setCode(""); toast({ title: result.message });
    } catch (error) { toast({ title: "Chưa bật được xác thực hai bước", description: error instanceof Error ? error.message : "Kiểm tra mã rồi thử lại.", variant: "destructive" }); }
    finally { setLoading(false); }
  };

  const turnOff = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setLoading(true);
    try {
      const result = await disableTwoFactor(disablePassword, code);
      setTwoFactorEnabled(result.enabled); setDisablePassword(""); setCode(""); toast({ title: result.message });
    } catch (error) { toast({ title: "Không tắt được xác thực hai bước", description: error instanceof Error ? error.message : "Kiểm tra mật khẩu và mã rồi thử lại.", variant: "destructive" }); }
    finally { setLoading(false); }
  };

  return <>
    <PhoneVerificationCard />
    <Card className="mb-4 p-6">
      <h3 className="mb-4 flex items-center gap-2 font-bold"><Lock className="size-4 text-green-600"/>Đổi mật khẩu</h3>
      <form onSubmit={submitPassword} className="space-y-3">
        <div><Label htmlFor="security-current-password">Mật khẩu hiện tại</Label><PasswordInput id="security-current-password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} wrapperClassName="mt-1" required/></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor="security-new-password">Mật khẩu mới</Label><PasswordInput id="security-new-password" autoComplete="new-password" minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} wrapperClassName="mt-1" required/></div>
          <div><Label htmlFor="security-confirm-password">Nhập lại mật khẩu mới</Label><PasswordInput id="security-confirm-password" autoComplete="new-password" minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} wrapperClassName="mt-1" required/></div>
        </div>
        <Button type="submit" disabled={loading}>Cập nhật mật khẩu</Button>
      </form>
    </Card>

    <Card className="p-6">
      <h3 className="mb-2 flex items-center gap-2 font-bold"><Shield className="size-4 text-green-600"/>Xác thực 2 bước</h3>
      <p className="mb-4 text-sm text-stone-600">Dùng ứng dụng xác thực như Google Authenticator, Microsoft Authenticator hoặc 1Password. Mỗi lần đăng nhập cần thêm mã 6 chữ số.</p>
      {twoFactorEnabled ? <>
        <p className="mb-4 flex items-center gap-2 text-sm font-medium text-green-700"><CheckCircle2 className="size-4"/>Đang bật xác thực hai bước</p>
        <form onSubmit={turnOff} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="security-disable-password">Mật khẩu hiện tại</Label><PasswordInput id="security-disable-password" autoComplete="current-password" value={disablePassword} onChange={(event) => setDisablePassword(event.target.value)} wrapperClassName="mt-1" required/></div>
            <div><Label htmlFor="security-disable-code">Mã xác thực</Label><Input id="security-disable-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-1" required/></div>
          </div>
          <Button type="submit" variant="outline" disabled={loading}>Tắt xác thực hai bước</Button>
        </form>
      </> : setup ? <form onSubmit={confirmSetup} className="space-y-3">
        <div className="flex flex-col items-start gap-3 rounded-xl bg-stone-50 p-4 sm:flex-row sm:items-center">
          <img src={setup.qr_code} alt="Mã QR để thêm AgriSmart vào ứng dụng xác thực" className="size-40 rounded-lg border bg-white p-2"/>
          <div className="text-sm"><p className="mb-2 font-semibold">Quét mã bằng ứng dụng xác thực</p><p>Nếu không quét được, nhập khóa này:</p><code className="mt-1 block break-all rounded bg-white p-2 text-xs">{setup.secret}</code><p className="mt-2 text-xs text-stone-500">Mã thiết lập hết hạn sau {setup.expires_in_minutes} phút.</p></div>
        </div>
        <div className="max-w-xs"><Label htmlFor="security-enable-code">Nhập mã 6 chữ số để xác nhận</Label><Input id="security-enable-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-1" required/></div>
        <div className="flex gap-2"><Button type="submit" disabled={loading}><KeyRound className="mr-2 size-4"/>Xác nhận và bật</Button><Button type="button" variant="ghost" onClick={() => setSetup(null)}>Hủy</Button></div>
      </form> : <Button type="button" variant="outline" disabled={loading} onClick={() => void startSetup()}>Thiết lập xác thực hai bước</Button>}
    </Card>
  </>;
}


function PhoneVerificationCard() {
  const [status, setStatus] = useState<WebPhoneStatus | null>(null);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [challenge, setChallenge] = useState<{ challenge: string; phone: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => deferEffect(() => {
    let active = true;
    setError("");
    void getWebPhoneStatus().then(result => { if (active) { setStatus(result); setPhone(result.phone); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được trạng thái xác minh."); });
    return () => { active = false; };
  }), [retry]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!status?.available || busy) return;
    setBusy(true); setError("");
    try {
      if (challenge) {
        const result = await confirmWebPhoneOtp(challenge.challenge, otp);
        setStatus(result); setPhone(result.phone); setChallenge(null); setOtp("");
      } else setChallenge(await requestWebPhoneOtp(phone.trim()));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không xác minh được số điện thoại."); }
    finally { setBusy(false); }
  }

  return <Card className="mb-4 space-y-3 p-6">
    <h3 className="font-bold">Xác minh số điện thoại</h3>
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!status && error && <Button size="sm" type="button" variant="outline" onClick={() => setRetry(value => value + 1)}>Thử lại</Button>}
    {!status && !error && <p className="text-sm">Đang tải trạng thái…</p>}
    {status?.verified && <p className="text-sm font-semibold text-green-800">Đã xác minh · {status.phone}</p>}
    {status && !status.available && <p className="text-sm text-stone-600">Dịch vụ OTP qua SMS chưa được cấu hình.</p>}
    {status?.available && <form className="space-y-2" onSubmit={submit}>
      {challenge ? <>
        <p className="text-sm">Nhập mã SMS gửi đến {challenge.phone}.</p>
        <Input aria-label="Mã OTP" placeholder="Mã OTP" required inputMode="numeric" minLength={4} maxLength={10}
          autoComplete="one-time-code" disabled={busy} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, ""))} />
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setChallenge(null); setOtp(""); setError(""); }}>Gửi lại mã hoặc đổi số</Button>
      </> : <Input type="tel" aria-label="Số di động Việt Nam" placeholder="Số di động Việt Nam" required autoComplete="tel"
        disabled={busy} value={phone} onChange={event => setPhone(event.target.value)} />}
      <Button size="sm" type="submit" disabled={busy || (!challenge && status.verified && status.phone === phone)}>
        {busy ? "Đang xử lý…" : challenge ? "Xác nhận mã" : "Gửi mã SMS"}
      </Button>
    </form>}
  </Card>;
}
