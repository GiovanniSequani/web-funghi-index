import React from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Cloud,
  CloudDownload,
  FolderArchive,
  HardDrive,
  KeyRound,
  FileText,
  Settings,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  MapPinned,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Scissors,
  Share2,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import {
  deleteTrack,
  downloadTrack, loadTrackMarkers,
  getAccountSupabaseClient,
  getArchiveConfig,
  loadArchiveData,
  requestPasswordReset,
  signIn,
  signOut,
  signUp,
  renameTrack,
  uploadPreparedTrack,
} from './client';
import { decodeCloudGpx, prepareImportedGpx } from './gpx';
import { createDerivedGpxExport } from './gpxExport';
import { formatTrackDate, getTrackDateIso } from './trackDate';
import { AccountArchiveError, type AccountSessionState, type ArchiveConfig, type ArchiveData, type CloudMapTrack, type GpxMapData, type GpxTrack, type PreparedGpxUpload } from './types';
import { normalizeTrackName, normalizeUsername, toAccountError, validateTrackName, validateUsername } from './validation';
import { AccountLifecyclePanel } from './AccountLifecyclePanel';
import { AccountRightsPanel } from './AccountRightsPanel';
import {
  acceptCurrentContributorTerms,
  recordMyLegalNoticeSeen,
  refuseCurrentContributorTerms,
} from './lifecycleClient';
import type { AccountLifecycleState } from './useAccountLifecycle';
import type { AccountLifecyclePublicConfig } from './lifecycle';
import { bundledDocumentsMatch } from '../legal/LegalDocument';
import './account.css';

type AuthView = 'login' | 'register';

const numberFormatter = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${numberFormatter.format(value / 1024)} KB`;
  return `${numberFormatter.format(value / 1024 ** 2)} MB`;
}

function AuthForm(props: {
  view: AuthView;
  config: ArchiveConfig | null;
  lifecycleConfig: AccountLifecyclePublicConfig | null;
  busy: boolean;
  error: string | null;
  notice: string | null;
  onViewChange: (view: AuthView) => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (email: string, password: string, username: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
}) {
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [acceptTerms, setAcceptTerms] = React.useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [resetMode, setResetMode] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const lifecycleRegistration = Boolean(
    props.lifecycleConfig?.api_available && props.lifecycleConfig.lifecycle_enabled,
  );
  const lifecycleDocumentsReady = lifecycleRegistration
    && bundledDocumentsMatch(
      props.lifecycleConfig?.current_terms_version ?? null,
      props.lifecycleConfig?.current_privacy_version ?? null,
    );
  const registrationReady = lifecycleRegistration
    ? lifecycleDocumentsReady
    : Boolean(props.lifecycleConfig && props.config);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    if (resetMode) {
      await props.onPasswordReset(email);
      return;
    }
    if (props.view === 'register') {
      const usernameError = validateUsername(username);
      if (usernameError) {
        setLocalError(usernameError);
        return;
      }
      if (!acceptTerms || !acceptPrivacy) {
        setLocalError('Per registrarti devi accettare i Termini e dichiarare di aver letto l’informativa privacy.');
        return;
      }
      await props.onRegister(email, password, normalizeUsername(username));
      return;
    }
    await props.onLogin(email, password);
  };

  const changeView = (view: AuthView) => {
    setResetMode(false);
    setLocalError(null);
    props.onViewChange(view);
  };

  return (
    <div className="account-auth">
      <div className="account-auth-tabs" role="tablist" aria-label="Accesso account">
        <button
          type="button"
          role="tab"
          aria-selected={props.view === 'login'}
          className={props.view === 'login' ? 'active' : ''}
          onClick={() => changeView('login')}
        >
          <LogIn size={16} aria-hidden="true" />
          Accedi
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={props.view === 'register'}
          className={props.view === 'register' ? 'active' : ''}
          onClick={() => changeView('register')}
        >
          <UserPlus size={16} aria-hidden="true" />
          Registrati
        </button>
      </div>

      <form className="account-form" onSubmit={(event) => void submit(event)}>
        {props.view === 'register' && !resetMode && (
          <label>
            Username
            <input
              type="text"
              placeholder="es. mario_rossi"
              value={username}
              onChange={(event) => setUsername(event.target.value.toLowerCase())}
              autoComplete="username"
              inputMode="text"
              pattern="[a-z0-9_]{3,24}"
              minLength={3}
              maxLength={24}
              required
            />
            <small>3-24 caratteri: lettere minuscole, numeri e underscore.</small>
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            placeholder="nome@email.it"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>
        {!resetMode && (
          <div className="account-password-group">
            <label htmlFor="account-password">Password</label>
            <span className="account-password-field">
              <input
                id="account-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={props.view === 'login' ? 'current-password' : 'new-password'}
                minLength={6}
                required
              />
              <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}>
                {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </span>
          </div>
        )}

        {props.view === 'register' && !resetMode && (
          <div className="legal-acceptances">
            {!registrationReady && <p className="account-inline-note">Caricamento versioni legali…</p>}
            <label>
              <input type="checkbox" checked={acceptTerms} onChange={(event) => setAcceptTerms(event.target.checked)} />
              <span>
                {lifecycleRegistration
                  ? 'Accetto i Termini di utilizzo e dichiaro di avere almeno 18 anni'
                  : 'Accetto i Termini di utilizzo'}
                {lifecycleRegistration
                  ? <small>Versione {props.lifecycleConfig?.current_terms_version} · <a href="/termini/" target="_blank" rel="noreferrer">Leggi</a></small>
                  : props.config && <small>Versione {props.config.terms_version} · <a href="/termini/" target="_blank" rel="noreferrer">Leggi</a></small>}
              </span>
            </label>
            <label>
              <input type="checkbox" checked={acceptPrivacy} onChange={(event) => setAcceptPrivacy(event.target.checked)} />
              <span>
                {lifecycleRegistration
                  ? 'Dichiaro di aver letto l’informativa privacy corrente'
                  : 'Dichiaro di aver letto l’informativa privacy'}
                {lifecycleRegistration
                  ? <small>Versione {props.lifecycleConfig?.current_privacy_version} · <a href="/privacy/" target="_blank" rel="noreferrer">Leggi</a></small>
                  : props.config && <small>Versione {props.config.privacy_version} · <a href="/privacy/" target="_blank" rel="noreferrer">Leggi</a></small>}
              </span>
            </label>

            {lifecycleRegistration && !lifecycleDocumentsReady && (
              <p className="account-message error" role="alert">I documenti richiesti dal server non corrispondono a quelli inclusi nel sito. Registrazione temporaneamente bloccata.</p>
            )}
          </div>
        )}

        {(localError || props.error) && <p className="account-message error" role="alert">{localError ?? props.error}</p>}
        {props.notice && <p className="account-message success" role="status">{props.notice}</p>}
        <button className="account-primary" type="submit" disabled={props.busy || (props.view === 'register' && !registrationReady)}>
          {props.busy ? 'Attendi…' : resetMode ? 'Invia link di recupero' : props.view === 'login' ? 'Accedi' : 'Crea account'}
        </button>
        {props.view === 'login' && (
          <button
            className="account-auth-link"
            type="button"
            onClick={() => { setResetMode((current) => !current); setLocalError(null); }}
          >
            {resetMode ? 'Torna all’accesso' : 'Password dimenticata?'}
          </button>
        )}
      </form>
    </div>
  );
}
function TrackRow(props: {
  track: GpxTrack;
  action: 'download' | 'share' | 'display' | 'edit' | 'rename' | 'delete' | null;
  partialDelete: boolean;
  onDownload: () => void;
  onShare: () => void;
  onDisplay: () => void;
  onEdit: () => void;
  visibleOnMap: boolean;
  onDelete: () => void;
  onRename: () => void;
  renaming: boolean;
  renameName: string;
  renameError: string | null;
  onRenameNameChange: (value: string) => void;
  onRenameSave: () => void;
  onRenameCancel: () => void;
  detail?: GpxMapData | 'loading' | 'error';
}) {
  const track = props.track;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const runMenuAction = (action: () => void) => () => { setMenuOpen(false); action(); };
  return (
    <li className="gpx-track-row">
      <div className="gpx-track-title">
        <strong>{track.display_name}</strong>
        <time dateTime={getTrackDateIso(track)}>{formatTrackDate(track)}</time>
      </div>
      {props.renaming && (
        <div className="gpx-rename-form">
          <label>Nuovo nome<input autoFocus value={props.renameName} maxLength={120} onChange={(event) => props.onRenameNameChange(event.target.value)} /></label>
          {props.renameError && <p className="account-message error" role="alert">{props.renameError}</p>}
          <div><button type="button" onClick={props.onRenameCancel}>Annulla</button><button type="button" onClick={props.onRenameSave} disabled={props.action === 'rename'}>{props.action === 'rename' ? 'Salvataggio…' : 'Salva nome'}</button></div>
        </div>
      )}
      <dl>
        <div><dt>Dimensione</dt><dd>{formatBytes(track.compressed_size_bytes)}</dd></div>
        <div><dt>Porcini</dt><dd>{props.detail === 'loading' || props.detail === undefined ? '…' : typeof props.detail === 'object' ? props.detail.porciniCount : '—'}</dd></div>
        <div><dt>Finferli</dt><dd>{props.detail === 'loading' || props.detail === undefined ? '…' : typeof props.detail === 'object' ? props.detail.finferliCount : '—'}</dd></div>
        {track.distance_m !== null && <div><dt>Distanza</dt><dd>{numberFormatter.format(track.distance_m / 1000)} km</dd></div>}
        {track.point_count !== null && <div><dt>Punti</dt><dd>{numberFormatter.format(track.point_count)}</dd></div>}
      </dl>
      {props.partialDelete && (
        <p className="account-message warning">File eliminato; completa la cancellazione dei metadati.</p>
      )}
      <div className="gpx-track-actions">
        <button className={props.visibleOnMap ? 'map-hide' : undefined} type="button" onClick={props.onDisplay} disabled={props.action !== null || props.partialDelete}>
          <MapPinned size={16} aria-hidden="true" />
          {props.action === 'display' ? 'Apertura…' : props.visibleOnMap ? 'Nascondi dalla mappa' : 'Mostra sulla mappa'}
        </button>
        <details className="gpx-track-menu" open={menuOpen}>
          <summary role="button" onClick={(event) => { event.preventDefault(); setMenuOpen((open) => !open); }} aria-label={'Altre opzioni per ' + track.display_name}><MoreHorizontal size={19} aria-hidden="true" /></summary>
          <div role="menu">
            <button type="button" role="menuitem" onClick={runMenuAction(props.onRename)} disabled={props.action !== null || props.partialDelete || props.renaming}><Pencil size={15} /> Rinomina</button>
            <button type="button" role="menuitem" onClick={runMenuAction(props.onEdit)} disabled={props.action !== null || props.partialDelete}><Scissors size={15} /> Modifica</button>
            <button type="button" role="menuitem" onClick={runMenuAction(props.onDownload)} disabled={props.action !== null || props.partialDelete}><CloudDownload size={15} /> {props.action === 'download' ? 'Preparazione…' : 'Scarica GPX'}</button>
            <button type="button" role="menuitem" onClick={runMenuAction(props.onShare)} disabled={props.action !== null || props.partialDelete}><Share2 size={15} /> {props.action === 'share' ? 'Preparazione…' : 'Condividi GPX'}</button>
            <button className="danger" type="button" role="menuitem" onClick={runMenuAction(props.onDelete)} disabled={props.action !== null}><Trash2 size={15} /> {props.action === 'delete' ? 'Cancellazione…' : props.partialDelete ? 'Completa cancellazione' : 'Elimina'}</button>
          </div>
        </details>
      </div>
    </li>
  );
}

export function AccountArchiveDrawer(props: {
  sessionState: AccountSessionState;
  lifecycle: AccountLifecycleState;
  onClose: () => void;
  initialView?: AuthView;
  onShowTrack: (track: CloudMapTrack) => void;
  onEditTrack: (track: CloudMapTrack) => void;
  onTrackDeleted?: (trackId: string) => void;
  onTrackRenamed?: (trackId: string, name: string) => void;
  visibleTrackIds: ReadonlySet<string>;
  onHideTrack: (trackId: string) => void;
}) {
  const { sessionState } = props;
  const [authView, setAuthView] = React.useState<AuthView>(props.initialView ?? 'login');
  const [publicConfig, setPublicConfig] = React.useState<ArchiveConfig | null>(null);
  const [archive, setArchive] = React.useState<ArchiveData | null>(null);
  const [loadingArchive, setLoadingArchive] = React.useState(false);
  const [archiveError, setArchiveError] = React.useState<string | null>(null);
  const [authBusy, setAuthBusy] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);
  const [trackActions, setTrackActions] = React.useState<Record<string, 'download' | 'share' | 'display' | 'edit' | 'rename' | 'delete'>>({});
  const [preparedUpload, setPreparedUpload] = React.useState<{ file: File; prepared: PreparedGpxUpload } | null>(null);
  const [uploadName, setUploadName] = React.useState('');
  const [uploadBusy, setUploadBusy] = React.useState(false);
  const [uploadNotice, setUploadNotice] = React.useState<string | null>(null);
  const [renamingTrackId, setRenamingTrackId] = React.useState<string | null>(null);
  const [renameName, setRenameName] = React.useState('');
  const [renameError, setRenameError] = React.useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [trackDetails, setTrackDetails] = React.useState<Record<string, GpxMapData | 'loading' | 'error'>>({});
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);  const [partialDeletes, setPartialDeletes] = React.useState<Set<string>>(() => new Set());
  const loadSequence = React.useRef(0);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props.onClose, settingsOpen]);

  React.useEffect(() => { if (!sessionState.session) setSettingsOpen(false); }, [sessionState.session]);

  React.useEffect(() => {
    let active = true;
    void getArchiveConfig()
      .then((config) => {
        if (active) setPublicConfig(config);
      })
      .catch((error) => {
        if (active) setArchiveError(toAccountError(error).message);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshArchive = React.useCallback(async () => {
    if (!sessionState.session || !props.lifecycle.fullAccess) return;
    const sequence = ++loadSequence.current;
    setLoadingArchive(true);
    setArchiveError(null);
    try {
      const data = await loadArchiveData();
      if (sequence !== loadSequence.current) return;
      setArchive(data);
      setPublicConfig(data.config);
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      const normalized = toAccountError(error);
      setArchiveError(normalized.message);
      if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
    } finally {
      if (sequence === loadSequence.current) setLoadingArchive(false);
    }
  }, [props.lifecycle.fullAccess, sessionState.session]);

  React.useEffect(() => {
    if (!sessionState.session || !props.lifecycle.fullAccess) {
      loadSequence.current += 1;
      setArchive(null);
      setPreparedUpload(null);
      setTrackDetails({});
      setLoadingArchive(false);
      return;
    }
    void refreshArchive();
  }, [props.lifecycle.fullAccess, refreshArchive, sessionState.session]);

  React.useEffect(() => {
    if (!archive) return;
    let active = true;
    const pending = archive.tracks.filter((track) => !trackDetails[track.id]);
    if (pending.length === 0) return;
    setTrackDetails((current) => Object.fromEntries([...Object.entries(current), ...pending.map((track) => [track.id, 'loading' as const])]));
    let cursor = 0;
    const workers = Array.from({ length: Math.min(3, pending.length) }, async () => {
      while (cursor < pending.length && active) {
        const track = pending[cursor++];
        try {
          const data = await decodeCloudGpx(await downloadTrack(track), track.original_filename, archive.config);
          if (active) setTrackDetails((current) => ({ ...current, [track.id]: data }));
        } catch { if (active) setTrackDetails((current) => ({ ...current, [track.id]: 'error' })); }
      }
    });
    void Promise.all(workers);
    return () => { active = false; };
  }, [archive]);
  const runAuth = async (action: () => Promise<void>): Promise<boolean> => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await action();
      return true;
    } catch (error) {
      setAuthError(toAccountError(error).message);
      return false;
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (await runAuth(signOut)) props.onClose();
  };

  const runLifecycleAction = async (
    action: (termsVersion: string, privacyVersion: string) => Promise<import('./lifecycle').AccountAccess>,
  ) => {
    const termsVersion = props.lifecycle.config?.current_terms_version;
    const privacyVersion = props.lifecycle.config?.current_privacy_version;
    if (!termsVersion || !privacyVersion) {
      throw new Error('Le versioni correnti dei documenti non sono disponibili.');
    }
    const nextAccess = await action(termsVersion, privacyVersion);
    props.lifecycle.applyAccess(nextAccess);
  };

  const prepareDerivedExport = async (track: GpxTrack) => {
    // Always read the current metadata before exporting. The Storage GPX is
    // immutable, while name and trim are server-authoritative database state.
    const currentArchive = await loadArchiveData();
    const currentTrack = currentArchive.tracks.find((item) => item.id === track.id);
    if (!currentTrack) throw new AccountArchiveError('track_not_found', 'Traccia non trovata. Aggiorna l’archivio e riprova.');
    setArchive(currentArchive);

    const cached = trackDetails[currentTrack.id];
    const data = typeof cached === 'object'
      ? cached
      : await decodeCloudGpx(await downloadTrack(currentTrack), currentTrack.original_filename, currentArchive.config);
    const markers = await loadTrackMarkers(currentTrack.id);
    return createDerivedGpxExport(currentTrack, data, markers);
  };

  const handleDownload = async (track: GpxTrack) => {
    setTrackActions((current) => ({ ...current, [track.id]: 'download' }));
    setArchiveError(null);
    try {
      const { blob, filename } = await prepareDerivedExport(track);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (error) {
      const normalized = toAccountError(error);
      setArchiveError(normalized.message);
      if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
    } finally {
      setTrackActions((current) => {
        const next = { ...current };
        delete next[track.id];
        return next;
      });
    }
  };

  const handleShare = async (track: GpxTrack) => {
    setTrackActions((current) => ({ ...current, [track.id]: 'share' }));
    setArchiveError(null);
    try {
      const { blob, filename } = await prepareDerivedExport(track);
      const file = new File([blob], filename, { type: blob.type });
      if (!navigator.share || !navigator.canShare?.({ files: [file] })) {
        throw new AccountArchiveError('unknown', 'La condivisione di file non è supportata da questo browser. Scarica il GPX per condividerlo.');
      }
      await navigator.share({ files: [file], title: track.display_name });
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') {
        const normalized = toAccountError(error);
        setArchiveError(normalized.message);
        if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
      }
    } finally {
      setTrackActions((current) => {
        const next = { ...current };
        delete next[track.id];
        return next;
      });
    }
  };

  const handleDisplay = async (track: GpxTrack) => {
    if (!archive) return;
    if (props.visibleTrackIds.has(track.id)) { props.onHideTrack(track.id); return; }
    setTrackActions((current) => ({ ...current, [track.id]: 'display' }));
    setArchiveError(null);
    try {
      const cached = trackDetails[track.id];
      const data = typeof cached === 'object' ? cached : await decodeCloudGpx(await downloadTrack(track), track.original_filename, archive.config);
      if (data.lines.features.length === 0) throw new Error('La traccia non contiene segmenti visualizzabili.');
      const markers = await loadTrackMarkers(track.id);
      props.onShowTrack({ id: track.id, name: track.display_name, data, track, markers });
    } catch (error) { setArchiveError(toAccountError(error).message); }
    finally {
      setTrackActions((current) => { const next = { ...current }; delete next[track.id]; return next; });
    }
  };


  const handleEdit = async (track: GpxTrack) => {
    if (!archive) return;
    setTrackActions((current) => ({ ...current, [track.id]: 'edit' }));
    setArchiveError(null);
    try {
      const cached = trackDetails[track.id];
      const data = typeof cached === 'object' ? cached : await decodeCloudGpx(await downloadTrack(track), track.original_filename, archive.config);
      if (data.lines.features.length === 0) throw new Error('La traccia non contiene segmenti visualizzabili.');
      const markers = await loadTrackMarkers(track.id);
      props.onEditTrack({ id: track.id, name: track.display_name, data, track, markers });
    } catch (error) {
      const normalized = toAccountError(error);
      setArchiveError(normalized.message);
      if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
    } finally {
      setTrackActions((current) => { const next = { ...current }; delete next[track.id]; return next; });
    }
  };
  const handleFile = async (file: File | undefined) => {
    if (!file || !archive) return;
    setUploadBusy(true); setArchiveError(null); setUploadNotice(null); setPreparedUpload(null);
    try {
      const prepared = await prepareImportedGpx(file, archive.config);
      setPreparedUpload({ file, prepared }); setUploadName(prepared.suggestedName);
    } catch (error) { setArchiveError(toAccountError(error).message); }
    finally { setUploadBusy(false); }
  };

  const handleUpload = async () => {
    if (!preparedUpload) return;
    const validationError = validateTrackName(uploadName);
    if (validationError) { setArchiveError(validationError); return; }
    setUploadBusy(true); setArchiveError(null); setUploadNotice(null);
    try {
      await uploadPreparedTrack({ displayName: uploadName, originalFilename: preparedUpload.file.name, prepared: preparedUpload.prepared });
      setPreparedUpload(null); setUploadName(''); setUploadNotice('Traccia salvata nel cloud.');
      await refreshArchive();
    } catch (error) {
      const normalized = toAccountError(error);
      setArchiveError(normalized.message);
      if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
    } finally { setUploadBusy(false); }
  };
  const startRename = (track: GpxTrack) => {
    setRenamingTrackId(track.id);
    setRenameName(track.display_name);
    setRenameError(null);
  };

  const cancelRename = () => {
    setRenamingTrackId(null);
    setRenameName('');
    setRenameError(null);
  };

  const saveRename = async (track: GpxTrack) => {
    const validationError = validateTrackName(renameName);
    if (validationError) { setRenameError(validationError); return; }
    setTrackActions((current) => ({ ...current, [track.id]: 'rename' }));
    setRenameError(null);
    try {
      const updated = await renameTrack(track, renameName);
      const normalizedName = updated.display_name || normalizeTrackName(renameName);
      setArchive((current) => current ? { ...current, tracks: current.tracks.map((item) => item.id === track.id ? { ...item, ...updated, display_name: normalizedName, storage_path: item.storage_path } : item) } : current);
      props.onTrackRenamed?.(track.id, normalizedName);
      cancelRename();
    } catch (error) {
      const normalized = toAccountError(error);
      setRenameError(normalized.message);
      if (normalized.code === 'track_not_found') void refreshArchive();
      if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
    } finally {
      setTrackActions((current) => { const next = { ...current }; delete next[track.id]; return next; });
    }
  };
  const handleDelete = async (track: GpxTrack) => {
    if (!partialDeletes.has(track.id) && !window.confirm(`Eliminare definitivamente “${track.display_name}”?`)) return;
    setTrackActions((current) => ({ ...current, [track.id]: 'delete' }));
    setArchiveError(null);
    try {
      await deleteTrack(track);
      props.onTrackDeleted?.(track.id);
      setPartialDeletes((current) => {
        const next = new Set(current);
        next.delete(track.id);
        return next;
      });
      setArchive((current) => current ? { ...current, tracks: current.tracks.filter((item) => item.id !== track.id) } : current);
    } catch (error) {
      const normalized = toAccountError(error) as AccountArchiveError;
      setArchiveError(normalized.message);
      if (normalized.partial) setPartialDeletes((current) => new Set(current).add(track.id));
      if (normalized.code === 'session_expired') void getAccountSupabaseClient().auth.signOut();
    } finally {
      setTrackActions((current) => {
        const next = { ...current };
        delete next[track.id];
        return next;
      });
    }
  };

  return (
    <aside
      className={`account-archive-drawer${sessionState.session ? ' is-authenticated' : ''}`}
      role="dialog"
      aria-label="Account e archivio GPX"
      aria-modal="false"
    >
      <header className="account-drawer-header">
        {settingsOpen && <button className="account-back account-settings-back desktop-only" type="button" onClick={() => setSettingsOpen(false)} aria-label="Torna all’archivio"><ArrowLeft size={19} aria-hidden="true" /></button>}
        <button ref={closeButtonRef} className="account-back mobile-only" type="button" onClick={settingsOpen ? () => setSettingsOpen(false) : props.onClose} aria-label={settingsOpen ? 'Torna all’archivio' : 'Indietro dalla schermata account'}>
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <div>
          <p>{sessionState.session ? 'Area personale' : 'Account FunghiTracker'}</p>
          <h1>{settingsOpen ? 'Impostazioni' : sessionState.session ? 'Il tuo archivio' : 'Accedi o registrati'}</h1>
        </div>
        <button className="account-close desktop-only" type="button" onClick={props.onClose} aria-label="Chiudi account e archivio">
          <X size={19} aria-hidden="true" />
        </button>
      </header>

      <div className="account-drawer-content">
        {sessionState.loading && <div className="account-state"><span className="details-spinner" /> Ripristino sessione…</div>}
        {sessionState.error && <p className="account-message error" role="alert">{sessionState.error}</p>}

        {sessionState.session && <section className="account-profile-card account-profile-compact">
          <span className="account-profile-avatar" aria-hidden="true"><UserRound size={24} /></span>
          <div className="account-profile-identity">
            <h2>{archive?.profile.username ?? sessionState.username ?? 'Utente'}</h2>
            <p>{sessionState.session.user.email}</p>
          </div>
          {!settingsOpen && <button type="button" onClick={() => setSettingsOpen(true)} aria-expanded={false}><Settings size={16} /> Impostazioni</button>}
        </section>}

        {sessionState.session && settingsOpen && <section className="account-settings" aria-label="Impostazioni personali">
          {authError && <p className="account-message error" role="alert">{authError}</p>}
          {authNotice && <p className="account-message success" role="status">{authNotice}</p>}
          <h2 className="account-settings-heading">Account</h2>
          <div className="account-settings-group">
          <details className="account-settings-option account-usage">
            <summary><span className="account-settings-button"><HardDrive size={17} aria-hidden="true" /> Utilizzo account</span><span className="account-settings-description">Stato dell’account, numero di percorsi e limiti dei file.</span></summary>
            <div className="archive-summary">
              <div><span>Stato</span><strong>{props.lifecycle.loading ? 'Verifica…' : props.lifecycle.access?.account_state === 'deletion_pending' ? 'In eliminazione' : props.lifecycle.fullAccess ? 'Attivo' : 'Limitato'}</strong></div>
              {props.lifecycle.fullAccess && <>
                <div><span>Tracce pronte</span><strong>{archive?.tracks.length ?? '—'} / {archive?.config.max_tracks_per_user ?? publicConfig?.max_tracks_per_user ?? '—'}</strong></div>
                <div><span>Massimo per file</span><strong>{archive?.config ? formatBytes(archive.config.max_compressed_bytes) : '—'}</strong></div>
                <div><span>GPX non compresso</span><strong>{archive?.config ? formatBytes(archive.config.max_uncompressed_bytes) : '—'}</strong></div>
              </>}
            </div>
          </details>
          <section className="account-password-settings">
            <button className="account-settings-button" aria-describedby="settings-password-description" type="button" disabled={authBusy || props.lifecycle.loading || props.lifecycle.access?.account_state === 'deletion_pending' || !sessionState.session.user.email} onClick={() => void runAuth(async () => {
              await requestPasswordReset(sessionState.session!.user.email!);
              setAuthNotice('Controlla la tua email per scegliere una nuova password.');
            })}><KeyRound size={17} aria-hidden="true" /> Cambia password</button>
            <p id="settings-password-description" className="account-settings-description">Ricevi via email il link per scegliere una nuova password.</p>
          </section>
          {!props.lifecycle.loading && (props.lifecycle.access || props.lifecycle.fullAccess) && <AccountRightsPanel accountState={props.lifecycle.access?.account_state ?? 'active'} settings />}
          </div>
          <h2 className="account-settings-heading">Documenti</h2>
          <nav className="account-settings-links" aria-label="Documenti account">
            <div><a className="account-settings-button" href="/termini/" target="_blank" rel="noreferrer"><FileText size={17} aria-hidden="true" /> Termini</a><p className="account-settings-description">Condizioni di utilizzo di FunghiTracker.</p></div>
            <div><a className="account-settings-button" href="/privacy/" target="_blank" rel="noreferrer"><FileText size={17} aria-hidden="true" /> Privacy</a><p className="account-settings-description">Come vengono trattati i tuoi dati personali.</p></div>
            <div><a className="account-settings-button" href="/account-e-dati/" target="_blank" rel="noreferrer"><FileText size={17} aria-hidden="true" /> Account e dati</a><p className="account-settings-description">Informazioni su accesso, conservazione e diritti.</p></div>
          </nav>
          <div className="account-settings-logout"><button className="account-settings-button" type="button" disabled={authBusy} onClick={() => void handleSignOut()}><LogOut size={17} aria-hidden="true" /> Esci</button><p className="account-settings-description">Chiudi la sessione su questo browser.</p></div>
        </section>}

        {!sessionState.loading && !sessionState.session && (
          <>
            <section className="account-intro">
              <span className="account-intro-icon" aria-hidden="true"><UserRound size={30} /></span>
              <h2>Accesso completo a FunghiTracker</h2>
              <p>Un account attivo abilita indice aggiornato, analisi del punto e archivio cloud.</p>
              <ul className="account-benefits">
                <li><CalendarDays size={18} aria-hidden="true" /><span><strong>Indice aggiornato</strong>Vedi l’ultimo giorno disponibile, senza il ritardo di 7 giorni.</span></li>
                <li><MapPinned size={18} aria-hidden="true" /><span><strong>Analisi del punto</strong>Leggi i fattori favorevoli e sfavorevoli dell’indice.</span></li>
                <li><Cloud size={18} aria-hidden="true" /><span><strong>Archivio personale</strong>Conserva in cloud percorsi, ritrovamenti e modifiche.</span></li>
              </ul>
            </section>
            <AuthForm
              view={authView}
              config={publicConfig}
              lifecycleConfig={props.lifecycle.config}
              busy={authBusy}
              error={authError}
              notice={authNotice}
              onViewChange={(view) => {
                setAuthView(view);
                setAuthError(null);
                setAuthNotice(null);
              }}
              onLogin={async (email, password) => { await runAuth(async () => {
                await signIn(email, password);
                await props.lifecycle.refresh('interactive_login');
              }); }}
              onRegister={async (email, password, username) => { await runAuth(async () => {
                if (!props.lifecycle.config) throw new Error('Configurazione account non disponibile. Riprova.');
                const result = await signUp({
                  email,
                  password,
                  username,
                  lifecycleConfig: props.lifecycle.config,
                });
                if (!result.session) {
                  setAuthView('login');
                  setAuthNotice('Account creato. Controlla l’email e confermala prima di accedere.');
                }
              }); }}
              onPasswordReset={async (email) => { await runAuth(async () => {
                await requestPasswordReset(email);
                setAuthNotice('Se esiste un account per questa email, riceverai un link per scegliere una nuova password.');
              }); }}
            />
          </>
        )}

        {sessionState.session && props.lifecycle.loading && (
          <div className="account-state"><span className="details-spinner" /> Verifica stato account…</div>
        )}

        {sessionState.session && !settingsOpen && !props.lifecycle.loading && !props.lifecycle.fullAccess && (
          <AccountLifecyclePanel
            config={props.lifecycle.config}
            access={props.lifecycle.access}
            loading={props.lifecycle.loading}
            error={props.lifecycle.error}
            busy={authBusy}
            onNoticeSeen={() => runLifecycleAction(recordMyLegalNoticeSeen)}
            onAccept={() => runLifecycleAction(acceptCurrentContributorTerms)}
            onRefuse={() => runLifecycleAction(refuseCurrentContributorTerms)}
            onRefresh={async () => { await props.lifecycle.refresh('account_action'); }}
            onSignOut={handleSignOut}
            showRights={false}
          />
        )}

        {sessionState.session && !settingsOpen && !props.lifecycle.loading && props.lifecycle.fullAccess && (
          <>
            {authError && <p className="account-message error" role="alert">{authError}</p>}

            <div className="archive-toolbar">
              <div><h2>Archivio</h2><p>Percorsi salvati in cloud</p></div>
              <div className="archive-toolbar-actions">
                <input ref={fileInputRef} className="gpx-hidden-input" type="file" accept=".gpx,.gpx.gz,application/gpx+xml,application/gzip" onChange={(event) => void handleFile(event.target.files?.[0])} disabled={uploadBusy || !archive} />
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploadBusy || !archive} aria-label="Importa GPX"><Upload size={17} aria-hidden="true" /></button>
                <button type="button" onClick={() => void refreshArchive()} disabled={loadingArchive} aria-label="Aggiorna archivio"><RefreshCw size={17} aria-hidden="true" /></button>
              </div>
            </div>
            {preparedUpload && <div className="gpx-upload-ready compact">
              <label>Nome traccia<input value={uploadName} maxLength={120} onChange={(event) => setUploadName(event.target.value)} /></label>
              <p>{preparedUpload.prepared.pointCount} punti · {formatBytes(preparedUpload.prepared.compressedSizeBytes)} compressi</p>
              <button className="account-primary" type="button" onClick={() => void handleUpload()} disabled={uploadBusy || !uploadName.trim()}>{uploadBusy ? 'Salvataggio…' : 'Salva nel cloud'}</button>
            </div>}
            {uploadNotice && <p className="account-message success" role="status">{uploadNotice}</p>}

            {archiveError && (
              <div className="account-error-block" role="alert">
                <p>{archiveError}</p>
                <button type="button" onClick={() => void refreshArchive()}>Riprova</button>
              </div>
            )}
            {loadingArchive && <div className="account-state"><span className="details-spinner" /> Caricamento archivio…</div>}
            {!loadingArchive && archive && archive.tracks.length === 0 && (
              <div className="account-empty">
                <FolderArchive size={30} aria-hidden="true" />
                <strong>Nessuna traccia pronta</strong>
                <p>Le tracce archiviate dall’app compariranno qui al termine del caricamento.</p>
              </div>
            )}
            {archive && archive.tracks.length > 0 && (
              <ul className="gpx-track-list">
                {archive.tracks.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    action={trackActions[track.id] ?? null}
                    partialDelete={partialDeletes.has(track.id)}
                    onDownload={() => void handleDownload(track)}
                    onShare={() => void handleShare(track)}
                    onDisplay={() => void handleDisplay(track)}
                    onEdit={() => void handleEdit(track)}
                    visibleOnMap={props.visibleTrackIds.has(track.id)}
                    onDelete={() => void handleDelete(track)}
                    onRename={() => startRename(track)}
                    renaming={renamingTrackId === track.id}
                    renameName={renamingTrackId === track.id ? renameName : track.display_name}
                    renameError={renamingTrackId === track.id ? renameError : null}
                    onRenameNameChange={(value) => { setRenameName(value); setRenameError(null); }}
                    onRenameSave={() => void saveRename(track)}
                    onRenameCancel={cancelRename}                    detail={trackDetails[track.id]}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
