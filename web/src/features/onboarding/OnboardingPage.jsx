import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Copy, Check, Home, LogOut, Share2, UserPlus, Users, LogIn, Mail, X } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { auth, googleProvider, isFirebaseConfigured } from '../../lib/firebase';
import { api } from '../../lib/api';
import { AyFaLogo, Badge, Button, Card } from '../../components/UI';
import { Input, Select } from '../../components/FormFields';

export function OnboardingPage() {
  const {
    user,
    family,
    mode,
    hasRealAccount,
    devAccounts,
    loginDev,
    loginWithToken,
    logout,
    refreshMe,
    refreshDevAccounts,
    pendingInviteCode,
    clearPendingInvite,
    toast,
  } = useApp();
  const navigate = useNavigate();

  const [authTab, setAuthTab] = useState(() => {
    const requested = sessionStorage.getItem('ayfa_auth_tab');
    if (requested === 'register') return 'register';
    return pendingInviteCode ? 'register' : 'login';
  });
  const [famTab, setFamTab] = useState(() => (pendingInviteCode ? 'join' : 'create'));
  const [email, setEmail] = useState(() => sessionStorage.getItem('ayfa_prefill_email') || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupLegacyPw, setSetupLegacyPw] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState('Anggota');
  const [isSignUp, setIsSignUp] = useState(
    () => sessionStorage.getItem('ayfa_auth_tab') === 'register' || Boolean(pendingInviteCode)
  );
  const [familyName, setFamilyName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [inviteCode, setInviteCode] = useState(() => pendingInviteCode || '');
  const [generatedInvite, setGeneratedInvite] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    sessionStorage.removeItem('ayfa_auth_tab');
    sessionStorage.removeItem('ayfa_prefill_email');
  }, []);

  useEffect(() => {
    if (pendingInviteCode) {
      setInviteCode(pendingInviteCode);
      setFamTab('join');
    }
  }, [pendingInviteCode]);

  const { data: invitePreview, isError: invitePreviewError } = useQuery({
    queryKey: ['invitePreview', pendingInviteCode],
    queryFn: () => api.get(`/invites/preview?code=${encodeURIComponent(pendingInviteCode)}`),
    enabled: Boolean(pendingInviteCode),
    retry: false,
  });

  const handleShareGeneratedInvite = async () => {
    if (!generatedInvite?.code) return;
    const link = `${window.location.origin}/?invite=${encodeURIComponent(generatedInvite.code)}`;
    const text = `Yuk gabung ke ruang keluarga "${family?.name || 'AyFa'}" di AyFa!\nBuka link: ${link}\nKode: ${generatedInvite.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Undangan ${family?.name || 'AyFa'}`, text, url: link });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await navigator.clipboard?.writeText(text);
    toast('Link & pesan undangan disalin!', 'success');
  };

  const handleDevLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    if (!email.trim()) {
      setLoginError('Email wajib diisi.');
      return;
    }
    if (setupLegacyPw) {
      if (password.trim().length < 6) {
        setLoginError('Kata sandi baru minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setLoginError('Konfirmasi kata sandi tidak sama.');
        return;
      }
    }
    setBusy(true);
    try {
      const res = await api.post('/auth/dev-login', {
        email: email.trim(),
        password,
        setupIfEmpty: setupLegacyPw,
      });
      await loginWithToken(res.token);
      toast(
        res.passwordSet
          ? `Kata sandi dibuat & selamat datang kembali, ${res.user.displayName}!`
          : `Selamat datang kembali, ${res.user.displayName}!`,
        'success'
      );
    } catch (err) {
      if (err.code === 'PASSWORD_NOT_SET') {
        setSetupLegacyPw(true);
        setLoginError('Akun lama ini belum memiliki kata sandi. Buat kata sandi baru (minimal 6 karakter) untuk mulai melindungi akunmu.');
      } else {
        setLoginError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDevRegister = async (e) => {
    e.preventDefault();
    setLoginError('');
    if (!displayName.trim() || !email.trim()) {
      toast('Nama dan email wajib diisi.', 'error');
      return;
    }
    if (password.trim().length < 6) {
      toast('Kata sandi minimal 6 karakter.', 'error');
      return;
    }
    if (password !== confirmPassword) {
      toast('Konfirmasi kata sandi tidak sama.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post('/auth/dev-register', {
        displayName: displayName.trim(),
        email: email.trim(),
        role,
        password,
      });
      localStorage.setItem('ayfa_has_account', 'true');
      await loginWithToken(res.token);
      refreshDevAccounts?.();
      toast(`Selamat datang, ${res.user.displayName}!`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFirebaseEmail = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      let cred;
      if (isSignUp) {
        if (!displayName.trim()) {
          toast('Nama panggilan wajib diisi.', 'error');
          setBusy(false);
          return;
        }
        cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
        const tok = await cred.user.getIdToken();
        await api.put(
          '/me/profile',
          { displayName: displayName.trim(), role },
          { token: tok }
        ).catch(() => {});
        localStorage.setItem('ayfa_has_account', 'true');
        await loginWithToken(tok);
      } else {
        cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        const tok = await cred.user.getIdToken();
        localStorage.setItem('ayfa_has_account', 'true');
        await loginWithToken(tok);
      }
      toast('Berhasil masuk!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const tok = await cred.user.getIdToken();
      localStorage.setItem('ayfa_has_account', 'true');
      await loginWithToken(tok);
      toast('Berhasil masuk dengan Google!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFamily = async (e) => {
    e.preventDefault();
    if (!familyName.trim()) {
      toast('Nama ruang keluarga wajib diisi.', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/families', { name: familyName.trim(), timezone });
      await refreshMe();
      toast('Ruang keluarga berhasil dibuat!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const cleanInviteInput = (raw) => {
    const val = String(raw || '').trim();
    const match = val.match(/[?&](?:invite|code)=([^&#\s]+)/i);
    const extracted = match ? decodeURIComponent(match[1]) : val;
    return extracted.replace(/\s+/g, '').toUpperCase();
  };

  const handleAcceptInvite = async (e) => {
    e.preventDefault();
    const code = cleanInviteInput(inviteCode);
    if (!code) {
      toast('Masukkan kode undangan terlebih dahulu.', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/invites/accept', { code });
      clearPendingInvite();
      await refreshMe();
      refreshDevAccounts?.();
      toast('Berhasil bergabung ke ruang keluarga!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!family?.id) return;
    setBusy(true);
    try {
      const inv = await api.post(`/families/${family.id}/invites`, { invitedEmail: '' });
      setGeneratedInvite(inv);
      toast('Kode undangan siap dibagikan ke pasangan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedInvite?.code) return;
    await navigator.clipboard?.writeText(generatedInvite.code);
    setCopied(true);
    toast('Kode undangan disalin!', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const demoAccounts = (Array.isArray(devAccounts) ? devAccounts : []).filter(
    (a) => a.familyId === 'fam-ayfa-demo'
  );

  return (
    <div className="min-h-screen bg-cream dark:bg-dark-bg flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex justify-center">
            <AyFaLogo size={58} />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-teal-deep dark:text-teal-200">
            AyFa
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xs mx-auto leading-relaxed">
            Satu ruang tenang untuk mengelola keuangan, jadwal, rumah, dan cerita berdua.
          </p>
        </div>

        {/* Incoming Invite Banner */}
        {pendingInviteCode && (
          <Card className="p-4 border-coral/60 bg-coral-soft/50 dark:bg-coral/15 flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-extrabold text-coral-dark dark:text-coral">
                Kamu Diundang Bergabung!
              </p>
              {invitePreview?.familyName ? (
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-snug">
                  Masuk atau daftar akun untuk bergabung ke ruang keluarga{' '}
                  <strong>{invitePreview.familyName}</strong> (Kode:{' '}
                  <span className="font-mono font-bold">{pendingInviteCode}</span>).
                </p>
              ) : invitePreviewError ? (
                <p className="text-xs text-rose-700 dark:text-rose-300">
                  Kode <span className="font-mono font-bold">{pendingInviteCode}</span> tidak ditemukan atau sudah digunakan.
                </p>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Kode undangan: <span className="font-mono font-bold">{pendingInviteCode}</span>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={clearPendingInvite}
              aria-label="Abaikan undangan"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:bg-black/5 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </Card>
        )}

        {/* Step 1: Sign In / Register */}
        {!user && (
          <Card className="p-5 space-y-4">
            {isFirebaseConfigured ? (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {isSignUp ? 'Buat Akun Baru' : 'Masuk ke AyFa'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsSignUp(!isSignUp)}
                    className="text-xs font-semibold text-teal-deep dark:text-teal-300 min-h-[44px]"
                  >
                    {isSignUp ? 'Sudah punya akun?' : 'Daftar dulu'}
                  </button>
                </div>
                <form onSubmit={handleFirebaseEmail} className="space-y-3">
                  {isSignUp && (
                    <>
                      <Input
                        label="Nama Panggilan"
                        placeholder="Contoh: Fakih / Intan"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        required
                      />
                      <Select
                        label="Peran di Keluarga"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                        options={[
                          { value: 'Suami', label: 'Suami' },
                          { value: 'Istri', label: 'Istri' },
                          { value: 'Anggota', label: 'Anggota Keluarga' },
                        ]}
                      />
                    </>
                  )}
                  <Input
                    label="Email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                  />
                  <Input
                    label="Kata Sandi"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                  />
                  <Button type="submit" disabled={busy} className="w-full">
                    <Mail className="w-4 h-4" />
                    {isSignUp ? 'Daftar dengan Email' : 'Masuk dengan Email'}
                  </Button>
                </form>
                <div className="relative text-center my-2">
                  <div className="border-t border-slate-200 dark:border-dark-border" />
                  <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-white dark:bg-dark-card px-2 text-[11px] text-slate-400">
                    atau
                  </span>
                </div>
                <Button variant="soft" onClick={handleGoogleSignIn} disabled={busy} className="w-full">
                  <LogIn className="w-4 h-4" /> Masuk dengan Google
                </Button>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {authTab === 'login' ? 'Masuk ke AyFa' : 'Buat Akun Baru'}
                  </h2>
                  {!hasRealAccount && <Badge tone="coral">{mode === 'dev' ? 'Mode Dev Lokal' : 'Demo'}</Badge>}
                </div>

                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setLoginError('');
                    }}
                    className={`min-h-[40px] rounded-lg text-xs font-bold ${
                      authTab === 'login' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('register');
                      setLoginError('');
                      setSetupLegacyPw(false);
                    }}
                    className={`min-h-[40px] rounded-lg text-xs font-bold ${
                      authTab === 'register' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Daftar Baru
                  </button>
                </div>

                {authTab === 'login' ? (
                  <div className="space-y-4">
                    <form onSubmit={handleDevLogin} className="space-y-3">
                      {loginError && (
                        <p className="text-xs font-semibold text-rose-600 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 rounded-xl px-3 py-2">
                          {loginError}
                        </p>
                      )}
                      <Input
                        label="Email"
                        type="email"
                        placeholder="nama@email.com"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (setupLegacyPw) setSetupLegacyPw(false);
                        }}
                        required
                      />
                      <Input
                        label={setupLegacyPw ? 'Kata Sandi Baru (min. 6 karakter)' : 'Kata Sandi'}
                        type="password"
                        placeholder="Masukkan kata sandi"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      {setupLegacyPw && (
                        <Input
                          label="Ulangi Kata Sandi Baru"
                          type="password"
                          placeholder="Ulangi kata sandi"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                        />
                      )}
                      <Button type="submit" disabled={busy} className="w-full">
                        <LogIn className="w-4 h-4" />
                        {busy ? 'Memverifikasi...' : setupLegacyPw ? 'Simpan Kata Sandi & Masuk' : 'Masuk'}
                      </Button>
                    </form>

                    {/* Demo accounts strictly hidden once any real account exists */}
                    {!hasRealAccount && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-dark-border">
                        <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          Atau coba akun demo:
                        </p>
                        {(demoAccounts.length > 0
                          ? demoAccounts
                          : [
                              { uid: 'uid-fakih', displayName: 'Fakih', email: 'fakih@ayfa.id', role: 'Suami' },
                              { uid: 'uid-intan', displayName: 'Intan', email: 'intan@ayfa.id', role: 'Istri' },
                            ]
                        ).map((acc) => (
                          <button
                            key={acc.uid}
                            type="button"
                            onClick={() => loginDev(acc.uid)}
                            className="w-full min-h-[54px] p-3 rounded-2xl border border-slate-200 dark:border-dark-border hover:border-teal-deep bg-cream/60 dark:bg-dark-bg flex items-center justify-between transition-all"
                          >
                            <div className="flex items-center gap-3 text-left min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-teal-deep text-white font-bold flex items-center justify-center shrink-0">
                                {acc.displayName.slice(0, 1)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{acc.displayName}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{acc.email}</p>
                              </div>
                            </div>
                            <Badge tone={acc.role === 'Istri' ? 'coral' : 'teal'}>{acc.role}</Badge>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleDevRegister} className="space-y-3">
                    <Input
                      label="Nama Panggilan"
                      placeholder="Contoh: Arif / Ibu Sari"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                    <Input
                      label="Email"
                      type="email"
                      placeholder="nama@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                    <Select
                      label="Peran di Keluarga"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      options={[
                        { value: 'Suami', label: 'Suami' },
                        { value: 'Istri', label: 'Istri' },
                        { value: 'Anggota', label: 'Anggota Keluarga' },
                      ]}
                    />
                    <Input
                      label="Kata Sandi (min. 6 karakter)"
                      type="password"
                      placeholder="Buat kata sandi"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <Input
                      label="Ulangi Kata Sandi"
                      type="password"
                      placeholder="Ulangi kata sandi"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                    <Button type="submit" disabled={busy} className="w-full">
                      <UserPlus className="w-4 h-4" />
                      {busy ? 'Membuat akun...' : 'Daftar & Lanjutkan'}
                    </Button>
                  </form>
                )}
              </>
            )}
          </Card>
        )}

        {/* Step 2: Create Family or Join via Invite */}
        {user && !family && (
          <Card className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Halo, {user.displayName}!
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Buat ruang keluarga baru atau gabung dengan kode undangan dari pasanganmu.
                </p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="min-h-[34px] px-2.5 rounded-xl bg-slate-100 dark:bg-dark-bg text-slate-600 dark:text-slate-300 text-[11px] font-bold flex items-center gap-1 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" /> Ganti Akun
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
              <button
                type="button"
                onClick={() => setFamTab('create')}
                className={`min-h-[40px] rounded-lg text-xs font-bold ${
                  famTab === 'create' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Buat Ruang Baru
              </button>
              <button
                type="button"
                onClick={() => setFamTab('join')}
                className={`min-h-[40px] rounded-lg text-xs font-bold ${
                  famTab === 'join' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Gabung Undangan
              </button>
            </div>

            {famTab === 'create' ? (
              <form onSubmit={handleCreateFamily} className="space-y-3">
                <Input
                  label="Nama Ruang Keluarga"
                  placeholder="Contoh: Keluarga Arif & Sari"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  required
                />
                <Select
                  label="Zona Waktu"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  options={[
                    { value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' },
                    { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' },
                    { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' },
                  ]}
                />
                <Button type="submit" disabled={busy} className="w-full">
                  <Home className="w-4 h-4" /> Buat Ruang Keluarga
                </Button>
              </form>
            ) : (
              <form onSubmit={handleAcceptInvite} className="space-y-3">
                <Input
                  label="Kode Undangan Pasangan"
                  placeholder="AYFA-XXXXXX"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  required
                />
                <Button type="submit" disabled={busy} className="w-full">
                  <Users className="w-4 h-4" /> Gabung Sekarang
                </Button>
              </form>
            )}
          </Card>
        )}

        {/* Step 3: Family Already Ready — Invite Partner Management */}
        {user && family && (
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{family.name}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Zona waktu: {family.timezone}</p>
              </div>
              <Badge tone="sage">Aktif</Badge>
            </div>

            {generatedInvite ? (
              <div className="rounded-xl bg-teal-soft dark:bg-teal-deep/40 p-4 text-center space-y-2">
                <p className="text-[11px] font-semibold text-teal-deep dark:text-teal-200">
                  Bagikan link atau kode ini kepada pasanganmu:
                </p>
                <p className="text-xl font-extrabold font-mono tracking-widest text-teal-deep dark:text-white">
                  {generatedInvite.code}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="coral" onClick={handleShareGeneratedInvite} className="text-xs">
                    <Share2 className="w-4 h-4" /> Bagikan Link
                  </Button>
                  <Button variant="soft" onClick={handleCopy} className="text-xs">
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? 'Disalin!' : 'Salin Kode'}
                  </Button>
                </div>
              </div>
            ) : (
              <Button onClick={handleCreateInvite} disabled={busy} className="w-full">
                <UserPlus className="w-4 h-4" /> Buat Kode Undangan Pasangan
              </Button>
            )}
            <Button variant="soft" onClick={() => navigate('/')} className="w-full text-xs">
              <Home className="w-4 h-4" /> Masuk ke Beranda
            </Button>
          </Card>
        )}

        <p className="text-center text-[11px] text-slate-400 dark:text-slate-500">
          AyFa • Dirancang hangat untuk keluarga Indonesia
        </p>
      </div>
    </div>
  );
}
