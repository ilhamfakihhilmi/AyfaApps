import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { sendPasswordResetEmail, updateProfile } from 'firebase/auth';
import {
  ArrowRightLeft,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Share2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../app/AppContext';
import { api } from '../lib/api';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import { formatDate } from '../lib/format';
import { compressImageToDataUrl } from '../lib/homeCard';
import { BottomSheet } from './BottomSheet';
import { Badge, Button, Card } from './UI';
import { Input, Select } from './FormFields';

function buildInviteLink(code) {
  return `${window.location.origin}/?invite=${encodeURIComponent(code)}`;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

export function AccountFamilySheet({ open, onClose }) {
  const {
    user,
    family,
    familyId,
    mode,
    loginWithToken,
    logout,
    refreshMe,
    refreshDevAccounts,
    pendingInviteCode,
    clearPendingInvite,
    toast,
  } = useApp();
  const queryClient = useQueryClient();

  const [busy, setBusy] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [latestCreatedInvite, setLatestCreatedInvite] = useState(null);

  // Switch account password verification state
  const [switchTarget, setSwitchTarget] = useState(null);
  const [switchPassword, setSwitchPassword] = useState('');
  const [switchConfirm, setSwitchConfirm] = useState('');
  const [switchSetupMode, setSwitchSetupMode] = useState(false);
  const [switchError, setSwitchError] = useState('');

  // Active user password setup / change state
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Edit profile state
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileRole, setProfileRole] = useState('Suami');
  const [profileAvatar, setProfileAvatar] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const avatarInputRef = useRef(null);

  const { data: membersData } = useQuery({
    queryKey: ['members', familyId],
    queryFn: () => api.get(`/families/${familyId}/members`),
    enabled: Boolean(open && familyId),
  });
  const members = Array.isArray(membersData) ? membersData : [];

  const { data: invitesData } = useQuery({
    queryKey: ['invites', familyId],
    queryFn: () => api.get(`/families/${familyId}/invites`),
    enabled: Boolean(open && familyId),
  });
  const invites = Array.isArray(invitesData) ? invitesData : [];

  const { data: invitePreview, isError: previewError } = useQuery({
    queryKey: ['invitePreview', pendingInviteCode],
    queryFn: () => api.get(`/invites/preview?code=${encodeURIComponent(pendingInviteCode)}`),
    enabled: Boolean(open && pendingInviteCode),
    retry: false,
  });

  useEffect(() => {
    if (!open) {
      setSwitchTarget(null);
      setSwitchPassword('');
      setSwitchConfirm('');
      setSwitchSetupMode(false);
      setSwitchError('');
      setPwOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setEditProfileOpen(false);
    }
  }, [open]);

  const toggleEditProfile = () => {
    if (!editProfileOpen) {
      setProfileName(user?.displayName || '');
      setProfileRole(user?.role || 'Anggota');
      setProfileAvatar(user?.avatarUrl || '');
    }
    setEditProfileOpen((v) => !v);
  };

  const handleAvatarPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 320, 0.78);
      if (dataUrl.length > 350000) {
        toast('Ukuran foto terlalu besar, pilih gambar lain.', 'error');
        return;
      }
      setProfileAvatar(dataUrl);
    } catch (err) {
      toast(err.message || 'Gagal memproses foto profil.', 'error');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const trimmed = profileName.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      toast('Nama panggilan harus 2–60 karakter.', 'error');
      return;
    }
    setProfileSaving(true);
    try {
      await api.put('/me/profile', {
        displayName: trimmed,
        role: profileRole,
        avatarUrl: profileAvatar,
      });
      if (isFirebaseConfigured && auth?.currentUser) {
        updateProfile(auth.currentUser, { displayName: trimmed }).catch(() => {});
      }
      await refreshMe();
      if (familyId) {
        queryClient.invalidateQueries({ queryKey: ['members', familyId] });
      }
      setEditProfileOpen(false);
      toast('Profil berhasil diperbarui!', 'success');
    } catch (err) {
      toast(err.message || 'Gagal menyimpan profil.', 'error');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!isFirebaseConfigured || !auth || !user?.email) return;
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, user.email);
      toast('Link ubah kata sandi sudah dikirim ke emailmu!', 'success');
    } catch (err) {
      toast(err.message || 'Gagal mengirim email ubah kata sandi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const activePendingInvite =
    latestCreatedInvite ||
    invites
      .filter((inv) => inv.status === 'pending' && new Date(inv.expiresAt).getTime() > Date.now())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] ||
    null;

  const handleCopy = async (key, text, label) => {
    const ok = await copyText(text).catch(() => false);
    if (ok) {
      setCopiedKey(key);
      toast(label, 'success');
      setTimeout(() => setCopiedKey(''), 2000);
    } else {
      toast('Gagal menyalin otomatis, silakan salin manual.', 'error');
    }
  };

  const handleShareInvite = async (inv) => {
    if (!inv?.code) return;
    const link = buildInviteLink(inv.code);
    const text = `Yuk gabung ke ruang keluarga "${family?.name || 'AyFa'}" di AyFa!\nBuka link ini: ${link}\nAtau masukkan kode: ${inv.code}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Undangan ${family?.name || 'AyFa'}`,
          text,
          url: link,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopy('share', text, 'Pesan & link undangan disalin! Tinggal tempel ke WhatsApp.');
  };

  const handleCreateInvite = async () => {
    if (!familyId) return;
    setBusy(true);
    try {
      const inv = await api.post(`/families/${familyId}/invites`, { invitedEmail: '' });
      setLatestCreatedInvite(inv);
      queryClient.invalidateQueries({ queryKey: ['invites', familyId] });
      toast('Kode & link undangan siap dibagikan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const startSwitch = (member) => {
    if (!member || member.uid === user?.uid) return;
    if (isFirebaseConfigured || mode !== 'dev') {
      if (member.email) {
        sessionStorage.setItem('ayfa_prefill_email', member.email);
      }
      handleLogoutSwitch();
      return;
    }
    setSwitchTarget(member);
    setSwitchPassword('');
    setSwitchConfirm('');
    setSwitchSetupMode(false);
    setSwitchError('');
  };

  const submitSwitchLogin = async (e) => {
    e.preventDefault();
    if (!switchTarget) return;
    setSwitchError('');
    if (switchSetupMode) {
      if (switchPassword.trim().length < 6) {
        setSwitchError('Kata sandi minimal 6 karakter.');
        return;
      }
      if (switchPassword !== switchConfirm) {
        setSwitchError('Konfirmasi kata sandi tidak sama.');
        return;
      }
    }
    setBusy(true);
    try {
      const res = await api.post('/auth/dev-login', {
        email: switchTarget.email,
        password: switchPassword,
        setupIfEmpty: switchSetupMode,
      });
      await loginWithToken(res.token);
      toast(
        res.passwordSet
          ? `Kata sandi dibuat & beralih ke ${switchTarget.displayName}!`
          : `Beralih ke akun ${switchTarget.displayName} (${switchTarget.role})`,
        'success'
      );
      setSwitchTarget(null);
      onClose?.();
    } catch (err) {
      if (err.code === 'PASSWORD_NOT_SET') {
        setSwitchSetupMode(true);
        setSwitchError('Akun ini belum memiliki kata sandi. Buat kata sandi baru (minimal 6 karakter) untuk mulai melindungi akun ini.');
      } else {
        setSwitchError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOwnPassword = async (e) => {
    e.preventDefault();
    if (newPassword.trim().length < 6) {
      toast('Kata sandi baru minimal 6 karakter.', 'error');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast('Konfirmasi kata sandi tidak sama.', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/me/password', {
        currentPassword: user?.hasPassword ? currentPassword : '',
        newPassword,
      });
      await refreshMe();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwOpen(false);
      toast('Kata sandi akun berhasil disimpan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterNewAccount = async () => {
    sessionStorage.setItem('ayfa_auth_tab', 'register');
    onClose?.();
    await logout();
  };

  const handleLogoutSwitch = async () => {
    onClose?.();
    await logout();
  };

  const cleanInviteInput = (raw) => {
    const val = String(raw || '').trim();
    const match = val.match(/[?&](?:invite|code)=([^&#\s]+)/i);
    const extracted = match ? decodeURIComponent(match[1]) : val;
    return extracted.replace(/\s+/g, '').toUpperCase();
  };

  const handleAcceptInvite = async (rawCode) => {
    const code = cleanInviteInput(rawCode);
    if (!code) {
      toast('Masukkan kode undangan terlebih dahulu.', 'error');
      return;
    }
    setBusy(true);
    try {
      const joinedFam = await api.post('/invites/accept', { code });
      clearPendingInvite();
      setJoinCode('');
      setJoinOpen(false);
      await refreshMe();
      refreshDevAccounts?.();
      queryClient.invalidateQueries();
      toast(`Berhasil bergabung ke ${joinedFam?.name || 'ruang keluarga'}!`, 'success');
      onClose?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Akun & Keluarga">
      <div className="space-y-4">
        {/* Conditional Incoming Invite Banner */}
        {pendingInviteCode && (
          <Card className="p-3.5 border-coral/60 bg-coral-soft/50 dark:bg-coral/15 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-extrabold text-coral-dark dark:text-coral">
                  Undangan Ruang Keluarga
                </p>
                {invitePreview?.familyName ? (
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-snug">
                    Gabung ke <strong>{invitePreview.familyName}</strong> (Kode:{' '}
                    <span className="font-mono font-bold">{pendingInviteCode}</span>)
                  </p>
                ) : previewError ? (
                  <p className="text-xs text-rose-700 dark:text-rose-300">
                    Kode <span className="font-mono font-bold">{pendingInviteCode}</span> tidak valid atau sudah digunakan.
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
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="coral"
                disabled={busy || previewError}
                onClick={() => handleAcceptInvite(pendingInviteCode)}
                className="text-xs min-h-[40px]"
              >
                Gabung Sekarang
              </Button>
              <Button
                variant="soft"
                onClick={handleLogoutSwitch}
                className="text-xs min-h-[40px]"
              >
                Pakai Akun Lain
              </Button>
            </div>
          </Card>
        )}

        {/* 1. Active Account */}
        <Card className="p-3.5 space-y-3 bg-cream/60 dark:bg-dark-bg">
          <div className="flex items-center gap-3">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.displayName || 'Profil'}
                className="w-11 h-11 rounded-2xl object-cover shrink-0 border border-slate-200/70 dark:border-dark-border"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-teal-deep text-white font-extrabold text-base flex items-center justify-center shrink-0">
                {(user?.displayName || 'A').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {user?.displayName}
                </p>
                <Badge tone={user?.role === 'Istri' ? 'coral' : 'teal'}>{user?.role || 'Anggota'}</Badge>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{user?.email}</p>
              <p className="text-[11px] font-semibold text-teal-deep dark:text-teal-300 truncate">
                {family?.name || 'Ruang Keluarga'}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleEditProfile}
              className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                editProfileOpen
                  ? 'bg-coral-soft text-coral-dark dark:bg-coral/20 dark:text-coral'
                  : 'bg-white dark:bg-dark-card border border-slate-200/80 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-dark-border/60'
              }`}
            >
              <Pencil className="w-3 h-3" /> {editProfileOpen ? 'Tutup' : 'Edit Profil'}
            </button>
          </div>

          {editProfileOpen && (
            <form
              onSubmit={handleSaveProfile}
              className="pt-3 border-t border-slate-200/70 dark:border-dark-border space-y-3"
            >
              <div className="flex items-center gap-3">
                {profileAvatar ? (
                  <img
                    src={profileAvatar}
                    alt="Preview foto profil"
                    className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-slate-200 dark:border-dark-border"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-teal-deep text-white font-extrabold text-xl flex items-center justify-center shrink-0">
                    {(profileName || user?.displayName || 'A').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarPick}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => avatarInputRef.current?.click()}
                    className="text-xs min-h-[36px] px-3"
                  >
                    <Camera className="w-3.5 h-3.5" /> Pilih Foto
                  </Button>
                  {profileAvatar && (
                    <Button
                      type="button"
                      variant="soft"
                      onClick={() => setProfileAvatar('')}
                      className="text-xs min-h-[36px] px-3 text-rose-600 dark:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Hapus Foto
                    </Button>
                  )}
                </div>
              </div>

              <Input
                label="Nama Panggilan"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="Nama panggilan kamu"
                required
              />
              <Select
                label="Peran di Keluarga"
                value={profileRole}
                onChange={(e) => setProfileRole(e.target.value)}
                options={[
                  { value: 'Suami', label: 'Suami' },
                  { value: 'Istri', label: 'Istri' },
                  { value: 'Anggota', label: 'Anggota Keluarga' },
                ]}
              />
              <div className="rounded-xl bg-slate-100/80 dark:bg-dark-card px-3 py-2 border border-slate-200/70 dark:border-dark-border">
                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Email</p>
                <p className="text-xs text-slate-700 dark:text-slate-200 truncate">{user?.email}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="soft"
                  onClick={() => setEditProfileOpen(false)}
                  className="text-xs min-h-[40px]"
                >
                  Batal
                </Button>
                <Button type="submit" disabled={profileSaving} className="text-xs min-h-[40px]">
                  {profileSaving ? 'Menyimpan...' : 'Simpan Profil'}
                </Button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="soft" onClick={handleLogoutSwitch} className="text-xs min-h-[40px]">
              <LogOut className="w-3.5 h-3.5" /> Keluar / Ganti
            </Button>
            <Button onClick={handleRegisterNewAccount} className="text-xs min-h-[40px]">
              <UserPlus className="w-3.5 h-3.5" /> Akun Baru
            </Button>
          </div>

          {isFirebaseConfigured && auth && user?.email && (
            <div className="pt-1 border-t border-slate-200/70 dark:border-dark-border">
              <button
                type="button"
                disabled={busy}
                onClick={handleSendPasswordReset}
                className="w-full flex items-center justify-center gap-1.5 text-[11px] font-bold text-teal-deep dark:text-teal-300 py-1.5 rounded-xl hover:bg-teal-soft/50 dark:hover:bg-teal-deep/25 transition-colors disabled:opacity-50"
              >
                <Mail className="w-3.5 h-3.5" /> Kirim Link Ubah Kata Sandi ke Email
              </button>
            </div>
          )}

          {mode === 'dev' && (
            <div className="pt-1 border-t border-slate-200/70 dark:border-dark-border space-y-2">
              {!user?.hasPassword && !pwOpen && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 p-2.5 flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-200 leading-snug">
                    Akun ini belum memiliki kata sandi. Atur sekarang agar aman saat berganti akun.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPwOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-[10px] font-bold shrink-0"
                  >
                    Atur
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setPwOpen((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 py-0.5"
              >
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-teal-deep dark:text-teal-300" />
                  {user?.hasPassword ? 'Ubah Kata Sandi Akun' : 'Atur Kata Sandi Akun'}
                </span>
                {pwOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {pwOpen && (
                <form onSubmit={handleSaveOwnPassword} className="space-y-2 pt-1">
                  {user?.hasPassword && (
                    <Input
                      label="Kata Sandi Saat Ini"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                    />
                  )}
                  <Input
                    label="Kata Sandi Baru (min. 6 karakter)"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  <Input
                    label="Ulangi Kata Sandi Baru"
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                  />
                  <Button type="submit" disabled={busy} className="w-full text-xs min-h-[38px]">
                    Simpan Kata Sandi
                  </Button>
                </form>
              )}
            </div>
          )}
        </Card>

        {/* 2. Family Members & Password-Protected Switch */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 px-0.5">
            <Users className="w-4 h-4 text-teal-deep dark:text-teal-300" />
            Anggota Keluarga ({members.length})
          </p>
          <div className="space-y-1.5">
            {members.map((m) => {
              const isMe = m.uid === user?.uid;
              const isTarget = switchTarget?.uid === m.uid;
              return (
                <div
                  key={m.uid}
                  className={`rounded-2xl border overflow-hidden ${
                    isMe
                      ? 'bg-teal-soft/50 dark:bg-teal-deep/25 border-teal-deep/30'
                      : isTarget
                        ? 'bg-coral-soft/30 dark:bg-coral/10 border-coral/50'
                        : 'bg-white dark:bg-dark-card border-slate-200/70 dark:border-dark-border'
                  }`}
                >
                  <div className="p-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {m.avatarUrl ? (
                        <img
                          src={m.avatarUrl}
                          alt={m.displayName || 'Anggota'}
                          className="w-9 h-9 rounded-xl object-cover shrink-0 border border-slate-200/70 dark:border-dark-border"
                        />
                      ) : (
                        <div
                          className={`w-9 h-9 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 ${
                            m.role === 'Istri' ? 'bg-coral text-white' : 'bg-teal-deep text-white'
                          }`}
                        >
                          {(m.displayName || 'A').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {m.displayName} <span className="font-normal text-slate-500">({m.role})</span>
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{m.email}</p>
                      </div>
                    </div>
                    {isMe ? (
                      <Badge tone="sage">Aktif</Badge>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (isTarget ? setSwitchTarget(null) : startSwitch(m))}
                        className="min-h-[34px] px-2.5 rounded-xl bg-teal-soft dark:bg-teal-deep/40 text-teal-deep dark:text-teal-100 text-[11px] font-bold flex items-center gap-1 shrink-0"
                      >
                        <ArrowRightLeft className="w-3 h-3" /> {isTarget ? 'Tutup' : 'Ganti'}
                      </button>
                    )}
                  </div>

                  {/* Password verification form to switch into member's account */}
                  {isTarget && (
                    <form onSubmit={submitSwitchLogin} className="px-3 pb-3 pt-2 border-t border-slate-200/70 dark:border-dark-border space-y-2.5">
                      <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-coral" />
                        {switchSetupMode
                          ? `Buat kata sandi pertama untuk ${m.displayName}`
                          : `Masukkan kata sandi akun ${m.displayName}`}
                      </p>
                      {switchError && (
                        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 rounded-lg px-2.5 py-1.5">
                          {switchError}
                        </p>
                      )}
                      <Input
                        label={switchSetupMode ? 'Kata Sandi Baru (min. 6 karakter)' : 'Kata Sandi'}
                        type="password"
                        autoFocus
                        placeholder="Masukkan kata sandi"
                        value={switchPassword}
                        onChange={(e) => setSwitchPassword(e.target.value)}
                        required
                      />
                      {switchSetupMode && (
                        <Input
                          label="Ulangi Kata Sandi Baru"
                          type="password"
                          placeholder="Ulangi kata sandi"
                          value={switchConfirm}
                          onChange={(e) => setSwitchConfirm(e.target.value)}
                          required
                        />
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="soft"
                          onClick={() => setSwitchTarget(null)}
                          className="text-xs min-h-[38px]"
                        >
                          Batal
                        </Button>
                        <Button type="submit" disabled={busy} className="text-xs min-h-[38px]">
                          {busy ? 'Memverifikasi...' : switchSetupMode ? 'Simpan & Masuk' : 'Masuk Akun'}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Invite Partner / Other Account */}
        <Card className="p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Undang Pasangan / Anggota Lain
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Berlaku 7 hari untuk 1 akun baru
              </p>
            </div>
            <Button
              variant={activePendingInvite ? 'soft' : 'primary'}
              disabled={busy}
              onClick={handleCreateInvite}
              className="text-[11px] px-2.5 py-1.5 min-h-[34px] shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {activePendingInvite ? 'Buat Baru' : 'Buat Kode'}
            </Button>
          </div>

          {activePendingInvite ? (
            <div className="rounded-2xl bg-teal-soft/70 dark:bg-teal-deep/35 p-3 space-y-2.5">
              <div className="text-center">
                <p className="text-[10px] font-semibold text-teal-deep dark:text-teal-200">
                  Kode Undangan Aktif
                </p>
                <p className="text-xl font-extrabold font-mono tracking-widest text-teal-deep dark:text-white">
                  {activePendingInvite.code}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-teal-100/70">
                  Berlaku s/d {formatDate(activePendingInvite.expiresAt)}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  variant="coral"
                  onClick={() => handleShareInvite(activePendingInvite)}
                  className="text-[11px] px-2 min-h-[38px]"
                >
                  <Share2 className="w-3.5 h-3.5" /> Bagikan
                </Button>
                <Button
                  variant="soft"
                  onClick={() =>
                    handleCopy('link', buildInviteLink(activePendingInvite.code), 'Link undangan disalin!')
                  }
                  className="text-[11px] px-2 min-h-[38px]"
                >
                  {copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  Link
                </Button>
                <Button
                  variant="soft"
                  onClick={() => handleCopy('code', activePendingInvite.code, 'Kode undangan disalin!')}
                  className="text-[11px] px-2 min-h-[38px]"
                >
                  {copiedKey === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  Kode
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Belum ada kode aktif. Tekan <strong>Buat Kode</strong> untuk mendapatkan link & kode undangan.
            </p>
          )}

          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
            <strong>Cara pakai:</strong> 1. Kirim link atau kode ke pasangan/anggota keluarga → 2. Mereka buka link, daftar/masuk akun, lalu tekan <strong>Gabung</strong>.
          </p>
        </Card>

        {/* 4. Join Another Family via Code (Collapsible) */}
        <div className="border border-slate-200/70 dark:border-dark-border rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setJoinOpen((v) => !v)}
            className="w-full p-3 flex items-center justify-between text-left bg-white dark:bg-dark-card"
          >
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-coral" /> Punya kode undangan keluarga lain?
            </span>
            {joinOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </button>
          {joinOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAcceptInvite(joinCode);
              }}
              className="p-3 pt-0 space-y-2.5 bg-white dark:bg-dark-card"
            >
              <Input
                label="Kode Undangan"
                placeholder="AYFA-XXXXXX"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                required
              />
              <Button type="submit" disabled={busy} className="w-full text-xs min-h-[40px]">
                Gabung Ruang Keluarga
              </Button>
            </form>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
