import { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { Copy, Check, Home, UserPlus, Users, LogIn, Mail } from 'lucide-react';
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
    devAccounts,
    loginDev,
    loginWithToken,
    refreshMe,
    toast,
  } = useApp();

  const [authTab, setAuthTab] = useState('demo');
  const [famTab, setFamTab] = useState('create');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState('Suami');
  const [isSignUp, setIsSignUp] = useState(false);
  const [familyName, setFamilyName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [inviteCode, setInviteCode] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleDevRegister = async (e) => {
    e.preventDefault();
    if (!displayName.trim() || !email.trim()) {
      toast('Nama dan email wajib diisi.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post('/auth/dev-register', {
        displayName: displayName.trim(),
        email: email.trim(),
        role,
      });
      await loginWithToken(res.token);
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
        cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      } else {
        cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      }
      const tok = await cred.user.getIdToken();
      await loginWithToken(tok);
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

  const handleAcceptInvite = async (e) => {
    e.preventDefault();
    if (!inviteCode.trim()) {
      toast('Masukkan kode undangan terlebih dahulu.', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/invites/accept', { code: inviteCode.trim().toUpperCase() });
      await refreshMe();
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
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Mulai Sekarang</h2>
                  <Badge tone="coral">{mode === 'dev' ? 'Mode Dev Lokal' : 'Demo'}</Badge>
                </div>

                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-dark-bg">
                  <button
                    type="button"
                    onClick={() => setAuthTab('demo')}
                    className={`min-h-[40px] rounded-lg text-xs font-bold ${
                      authTab === 'demo' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Akun Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('register')}
                    className={`min-h-[40px] rounded-lg text-xs font-bold ${
                      authTab === 'register' ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Daftar Baru
                  </button>
                </div>

                {authTab === 'demo' ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Pilih akun untuk mencoba sinkronisasi suami & istri secara langsung:
                    </p>
                    {(devAccounts.length > 0
                      ? devAccounts.filter((a) => a.familyId === 'fam-ayfa-demo')
                      : [
                          { uid: 'uid-fakih', displayName: 'Fakih', email: 'fakih@ayfa.id', role: 'Suami' },
                          { uid: 'uid-intan', displayName: 'Intan', email: 'intan@ayfa.id', role: 'Istri' },
                        ]
                    ).map((acc) => (
                      <button
                        key={acc.uid}
                        onClick={() => loginDev(acc.uid)}
                        className="w-full min-h-[58px] p-3.5 rounded-2xl border border-slate-200 dark:border-dark-border hover:border-teal-deep dark:hover:border-teal-400 bg-cream/60 dark:bg-dark-bg flex items-center justify-between transition-all active:scale-[0.99]"
                      >
                        <div className="flex items-center gap-3 text-left">
                          <div className="w-10 h-10 rounded-xl bg-teal-deep text-white font-bold flex items-center justify-center">
                            {acc.displayName.slice(0, 1)}
                          </div>
                          <div>
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{acc.displayName}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{acc.email}</p>
                          </div>
                        </div>
                        <Badge tone={acc.role === 'Istri' ? 'coral' : 'teal'}>{acc.role}</Badge>
                      </button>
                    ))}
                  </div>
                ) : (
                  <form onSubmit={handleDevRegister} className="space-y-3">
                    <Input
                      label="Nama Panggilan"
                      placeholder="Contoh: Arif"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                    <Input
                      label="Email"
                      type="email"
                      placeholder="arif@email.com"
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
                      ]}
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
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Halo, {user.displayName}!
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Buat ruang keluarga baru atau gabung dengan kode undangan dari pasanganmu.
              </p>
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
                  Bagikan kode ini kepada pasanganmu:
                </p>
                <p className="text-xl font-extrabold tracking-widest text-teal-deep dark:text-white">
                  {generatedInvite.code}
                </p>
                <Button variant="soft" onClick={handleCopy} className="w-full">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Disalin!' : 'Salin Kode Undangan'}
                </Button>
              </div>
            ) : (
              <Button onClick={handleCreateInvite} disabled={busy} className="w-full">
                <UserPlus className="w-4 h-4" /> Buat Kode Undangan Pasangan
              </Button>
            )}
          </Card>
        )}

        <p className="text-center text-[11px] text-slate-400 dark:text-slate-500">
          AyFa • Dirancang hangat untuk keluarga Indonesia
        </p>
      </div>
    </div>
  );
}
