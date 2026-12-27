import React, { useEffect, useMemo, useState } from 'react';
import { User, signInWithPopup, signOut } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import {
  Check,
  CornerDownRight,
  GitBranch,
  Lock,
  LogOut,
  RotateCcw,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  BOARD_SIZE,
  FILES,
  RANKS,
  applyMove,
  createInitialBoard,
  formatMoveNotation,
  getMovesForPiece,
} from '../engine/rules';
import {
  ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  sanitizeOpeningPayload,
} from '../firebase';
import {
  adminResetPlayerElo,
  adminSetPlayerBan,
  fetchLeaderboard,
} from '../services/playerAuth';
import {
  Coord,
  Move,
  MoveRecord,
  OpeningDefinition,
  OpeningMoveOption,
  OpeningStep,
  OpeningVariant,
  Piece,
  PlayerProfile,
  Side,
} from '../types/game';
import { PieceIcon } from './PieceIcon';

interface AdminOpeningModalProps {
  firebaseUser: User | null;
  isAdmin: boolean;
  authReady: boolean;
  openings: OpeningDefinition[];
  onOpeningDeleted?: (id: string) => void;
  onClose: () => void;
}

interface RecorderSnapshot {
  boardAfter: (Piece | null)[][];
  boardBefore: (Piece | null)[][];
  turn: Side;
  step: OpeningStep;
}

function formatStepSummary(step: OpeningStep): string {
  if (step.kind === 'any') {
    return step.sampleNotation ? `Any (e.g. ${step.sampleNotation})` : 'Any (*)';
  }
  const opts =
    step.options && step.options.length > 0
      ? step.options
      : step.notation
      ? [{ notation: step.notation }]
      : [];
  return opts.map((o) => o.notation).join(' / ');
}

function stepMatchesPrefix(a: OpeningStep, b: OpeningStep): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'any') return true;
  return (
    a.from?.row === b.from?.row &&
    a.from?.col === b.from?.col &&
    a.to?.row === b.to?.row &&
    a.to?.col === b.to?.col
  );
}

export const AdminOpeningModal: React.FC<AdminOpeningModalProps> = ({
  firebaseUser,
  isAdmin,
  authReady,
  openings,
  onOpeningDeleted,
  onClose,
}) => {
  const [authError, setAuthError] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState<boolean>(false);

  const [adminTab, setAdminTab] = useState<'openings' | 'players'>('openings');
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loadingPlayers, setLoadingPlayers] = useState<boolean>(false);
  const [playerActionMsg, setPlayerActionMsg] = useState<string | null>(null);
  const [busyPlayerKey, setBusyPlayerKey] = useState<string | null>(null);

  const [openingName, setOpeningName] = useState<string>('');
  const [branches, setBranches] = useState<RecorderSnapshot[][]>([[]]);
  const [activeBranchIdx, setActiveBranchIdx] = useState<number>(0);
  const [recSelected, setRecSelected] = useState<Coord | null>(null);
  const [markNextAsWildcard, setMarkNextAsWildcard] = useState<boolean>(false);
  const [addingAltMode, setAddingAltMode] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const initialBoard = useMemo(() => createInitialBoard(), []);

  const snapshots = branches[activeBranchIdx] ?? [];
  const lastSnapshot = snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;
  const canAddAlternative =
    lastSnapshot !== null && lastSnapshot.step.kind === 'move';

  const activeBoard =
    addingAltMode && lastSnapshot
      ? lastSnapshot.boardBefore
      : lastSnapshot
      ? lastSnapshot.boardAfter
      : initialBoard;

  const activeTurn: Side =
    addingAltMode && lastSnapshot
      ? lastSnapshot.turn
      : lastSnapshot
      ? lastSnapshot.turn === 'light'
        ? 'dark'
        : 'light'
      : 'light';

  const activeStepNumber = addingAltMode ? snapshots.length : snapshots.length + 1;

  const updateActiveBranch = (updater: (prev: RecorderSnapshot[]) => RecorderSnapshot[]) => {
    setBranches((prevBranches) =>
      prevBranches.map((branch, idx) => (idx === activeBranchIdx ? updater(branch) : branch))
    );
  };

  const recorderHistory = useMemo<MoveRecord[]>(() => {
    const activeSnaps = addingAltMode ? snapshots.slice(0, -1) : snapshots;
    const rec: MoveRecord[] = [];
    for (const snap of activeSnaps) {
      if (snap.step.kind === 'move' && snap.step.from && snap.step.to) {
        const p = snap.boardBefore[snap.step.from.row]?.[snap.step.from.col];
        if (p) {
          rec.push({
            move: { from: snap.step.from, to: snap.step.to, piece: p },
            notation: snap.step.notation || '',
            boardAfter: snap.boardAfter,
            capturedByLight: [],
            capturedByDark: [],
          });
        }
      }
    }
    return rec;
  }, [addingAltMode, snapshots]);

  const legalMovesForSelected = useMemo(() => {
    if (!recSelected) return [];
    const p = activeBoard[recSelected.row]?.[recSelected.col];
    if (!p || p.side !== activeTurn) return [];
    return getMovesForPiece(activeBoard, recSelected, false, recorderHistory);
  }, [activeBoard, activeTurn, recSelected, recorderHistory]);

  const targetMap = useMemo(() => {
    const map = new Map<string, Move>();
    for (const m of legalMovesForSelected) {
      map.set(`${m.to.row},${m.to.col}`, m);
    }
    return map;
  }, [legalMovesForSelected]);

  const activeAltOptions: OpeningMoveOption[] = useMemo(() => {
    if (!addingAltMode || !lastSnapshot || lastSnapshot.step.kind !== 'move') return [];
    return (
      lastSnapshot.step.options ??
      (lastSnapshot.step.from && lastSnapshot.step.to && lastSnapshot.step.notation
        ? [
            {
              notation: lastSnapshot.step.notation,
              from: lastSnapshot.step.from,
              to: lastSnapshot.step.to,
            },
          ]
        : [])
    );
  }, [addingAltMode, lastSnapshot]);

  useEffect(() => {
    setAuthError(null);
  }, [firebaseUser, isAdmin]);

  const loadPlayers = async () => {
    setLoadingPlayers(true);
    try {
      const list = await fetchLeaderboard();
      setPlayers(list);
    } catch {
      setPlayerActionMsg('Failed to load players from Firestore.');
    } finally {
      setLoadingPlayers(false);
    }
  };

  useEffect(() => {
    if (isAdmin && adminTab === 'players') {
      loadPlayers();
    }
  }, [isAdmin, adminTab]);

  const handleResetPlayerElo = async (player: PlayerProfile) => {
    setBusyPlayerKey(player.usernameKey);
    setPlayerActionMsg(null);
    try {
      await adminResetPlayerElo(player);
      setPlayerActionMsg(`Reset ${player.username}'s Elo to 0.`);
      await loadPlayers();
    } catch {
      setPlayerActionMsg(`Could not reset ${player.username}'s Elo.`);
    } finally {
      setBusyPlayerKey(null);
    }
  };

  const handleToggleBan = async (player: PlayerProfile) => {
    if (!firebaseUser) return;
    setBusyPlayerKey(player.usernameKey);
    setPlayerActionMsg(null);
    const nextBanned = !player.banned;
    try {
      await adminSetPlayerBan(
        player,
        nextBanned,
        nextBanned ? 'Banned by administrator.' : ''
      );
      if (!nextBanned) {
        const idToken = await firebaseUser.getIdToken();
        await fetch('/api/ranked/unban', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ usernameKey: player.usernameKey }),
        });
      }
      setPlayerActionMsg(
        nextBanned ? `Banned ${player.username}.` : `Unbanned ${player.username}.`
      );
      await loadPlayers();
    } catch {
      setPlayerActionMsg(`Failed to update ban state for ${player.username}.`);
    } finally {
      setBusyPlayerKey(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSubmittingAuth(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError('Popup blocked by browser. Please allow popups and try again.');
      } else {
        setAuthError('Could not complete Google sign-in.');
      }
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  const handleBranchFromOption = (stepIdx: number, opt: OpeningMoveOption) => {
    const targetSnap = snapshots[stepIdx];
    if (!targetSnap || targetSnap.step.kind !== 'move') return;

    // Check if an existing branch already follows this prefix + alternative option
    const existingIdx = branches.findIndex((branch) => {
      if (branch.length <= stepIdx) return false;
      for (let i = 0; i < stepIdx; i++) {
        if (!stepMatchesPrefix(branch[i].step, snapshots[i].step)) return false;
      }
      const bStep = branch[stepIdx].step;
      return (
        bStep.kind === 'move' &&
        bStep.from?.row === opt.from.row &&
        bStep.from?.col === opt.from.col &&
        bStep.to?.row === opt.to.row &&
        bStep.to?.col === opt.to.col
      );
    });

    if (existingIdx >= 0) {
      setActiveBranchIdx(existingIdx);
      setAddingAltMode(false);
      setMarkNextAsWildcard(false);
      setRecSelected(null);
      setSaveError(null);
      return;
    }

    if (branches.length >= 17) {
      setSaveError('Maximum 16 alternative continuation branches reached.');
      return;
    }

    const legal = getMovesForPiece(targetSnap.boardBefore, opt.from, false);
    const chosenMove = legal.find((m) => m.to.row === opt.to.row && m.to.col === opt.to.col);
    if (!chosenMove) return;

    const newBoardAfter = applyMove(targetSnap.boardBefore, chosenMove);
    const prefixSnaps = snapshots.slice(0, stepIdx);
    const branchedSnap: RecorderSnapshot = {
      boardBefore: targetSnap.boardBefore,
      boardAfter: newBoardAfter,
      turn: targetSnap.turn,
      step: {
        kind: 'move',
        notation: opt.notation,
        from: opt.from,
        to: opt.to,
        options: [opt],
      },
    };

    const nextBranches = [...branches, [...prefixSnaps, branchedSnap]];
    setBranches(nextBranches);
    setActiveBranchIdx(nextBranches.length - 1);
    setAddingAltMode(false);
    setMarkNextAsWildcard(false);
    setRecSelected(null);
    setSaveError(null);
  };

  const handleSquareClick = (row: number, col: number) => {
    const targetMove = targetMap.get(`${row},${col}`);
    if (targetMove && recSelected) {
      const notation = formatMoveNotation(targetMove);

      if (addingAltMode && lastSnapshot && lastSnapshot.step.kind === 'move') {
        const existingOpts = activeAltOptions;
        const alreadyIdx = existingOpts.findIndex(
          (o) =>
            o.from.row === targetMove.from.row &&
            o.from.col === targetMove.from.col &&
            o.to.row === targetMove.to.row &&
            o.to.col === targetMove.to.col
        );

        let nextOptions: OpeningMoveOption[];
        if (alreadyIdx >= 0) {
          if (existingOpts.length === 1) {
            setRecSelected(null);
            return;
          }
          nextOptions = existingOpts.filter((_, i) => i !== alreadyIdx);
        } else {
          nextOptions = [
            ...existingOpts,
            { notation, from: targetMove.from, to: targetMove.to },
          ];
        }

        const primaryOpt = nextOptions[0];
        const primaryLegal = getMovesForPiece(lastSnapshot.boardBefore, primaryOpt.from, false);
        const primaryMove = primaryLegal.find(
          (m) => m.to.row === primaryOpt.to.row && m.to.col === primaryOpt.to.col
        );

        const updatedLast: RecorderSnapshot = {
          ...lastSnapshot,
          boardAfter: primaryMove
            ? applyMove(lastSnapshot.boardBefore, primaryMove)
            : lastSnapshot.boardAfter,
          step: {
            kind: 'move',
            notation: primaryOpt.notation,
            from: primaryOpt.from,
            to: primaryOpt.to,
            options: nextOptions,
          },
        };

        updateActiveBranch((prev) => [...prev.slice(0, -1), updatedLast]);
        setRecSelected(null);
        setSaveError(null);
        return;
      }

      const nextBoard = applyMove(activeBoard, targetMove);
      const step: OpeningStep = markNextAsWildcard
        ? {
            kind: 'any',
            sampleNotation: notation,
          }
        : {
            kind: 'move',
            notation,
            from: targetMove.from,
            to: targetMove.to,
            options: [{ notation, from: targetMove.from, to: targetMove.to }],
          };

      updateActiveBranch((prev) => [
        ...prev,
        {
          boardAfter: nextBoard,
          boardBefore: activeBoard,
          turn: activeTurn,
          step,
        },
      ]);
      setMarkNextAsWildcard(false);
      setRecSelected(null);
      setSaveError(null);
      return;
    }

    const clickedPiece = activeBoard[row][col];
    if (clickedPiece && clickedPiece.side === activeTurn) {
      if (recSelected && recSelected.row === row && recSelected.col === col) {
        setRecSelected(null);
      } else {
        setRecSelected({ row, col });
      }
    } else {
      setRecSelected(null);
    }
  };

  const handleSkipWithoutSampleMove = () => {
    setAddingAltMode(false);
    setMarkNextAsWildcard(false);
    updateActiveBranch((prev) => [
      ...prev,
      {
        boardAfter: activeBoard,
        boardBefore: activeBoard,
        turn: activeTurn,
        step: { kind: 'any' },
      },
    ]);
    setRecSelected(null);
    setSaveError(null);
  };

  const handlePopStep = () => {
    setAddingAltMode(false);
    setMarkNextAsWildcard(false);
    updateActiveBranch((prev) => prev.slice(0, -1));
    setRecSelected(null);
  };

  const handleDeleteBranch = (idx: number) => {
    if (idx === 0 || branches.length <= 1) return;
    const nextBranches = branches.filter((_, i) => i !== idx);
    setBranches(nextBranches);
    setActiveBranchIdx((cur) => (cur >= nextBranches.length ? nextBranches.length - 1 : cur === idx ? 0 : cur > idx ? cur - 1 : cur));
    setAddingAltMode(false);
    setRecSelected(null);
  };

  const handleResetBuilder = () => {
    setAddingAltMode(false);
    setMarkNextAsWildcard(false);
    setBranches([[]]);
    setActiveBranchIdx(0);
    setRecSelected(null);
    setOpeningName('');
    setSaveError(null);
  };

  const handleSaveOpening = async () => {
    if (!firebaseUser || !isAdmin) return;

    const mainSteps = (branches[0] ?? []).map((s) => s.step);
    const variantLines: OpeningVariant[] = branches
      .slice(1)
      .filter((b) => b.length > 0)
      .map((b) => ({ steps: b.map((s) => s.step) }));

    let sanitized: { name: string; steps: OpeningStep[]; variants?: OpeningVariant[] };
    try {
      sanitized = sanitizeOpeningPayload(openingName, mainSteps, variantLines);
    } catch (validationErr) {
      setSaveError(
        validationErr instanceof Error ? validationErr.message : 'Invalid opening payload.'
      );
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const activeUser = auth.currentUser ?? firebaseUser;
      const liveUid = activeUser.uid;
      const payload: Record<string, unknown> = {
        name: sanitized.name,
        steps: sanitized.steps,
        createdBy: liveUid,
        createdAt: serverTimestamp(),
      };
      if (sanitized.variants && sanitized.variants.length > 0) {
        payload.variants = sanitized.variants;
      }
      try {
        await activeUser.getIdToken(false);
        await addDoc(collection(db, 'openings'), payload);
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        const firstCode =
          typeof firstErr === 'object' && firstErr !== null && 'code' in firstErr
            ? String((firstErr as { code?: unknown }).code)
            : '';
        if (firstCode === 'permission-denied' || firstMsg.includes('Missing or insufficient permissions')) {
          await activeUser.getIdToken(true);
          await addDoc(collection(db, 'openings'), payload);
        } else {
          throw firstErr;
        }
      }
      handleResetBuilder();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('Quota exceeded')) {
        setSaveError('Daily Firestore quota exceeded. Please try again tomorrow.');
      } else {
        setSaveError('Failed to save opening to Firebase.');
      }
      handleFirestoreError(error, OperationType.CREATE, 'openings');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOpening = async (id: string) => {
    if (!firebaseUser || !isAdmin) return;
    try {
      await deleteDoc(doc(db, 'openings', id));
      onOpeningDeleted?.(id);
    } catch (error) {
      setSaveError('Failed to delete opening.');
      handleFirestoreError(error, OperationType.DELETE, `openings/${id}`);
    }
  };

  const lastAltChoice =
    activeAltOptions.length > 1 ? activeAltOptions[activeAltOptions.length - 1] : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${
          isAdmin ? 'max-w-3xl' : 'max-w-md'
        } max-h-[90vh] bg-[#272522] border border-white/12 rounded-lg shadow-2xl flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#81b64c]" />
            <h2 className="text-base font-bold text-[#f1efe9]">
              {isAdmin ? 'Admin — Opening Studio' : 'Admin Sign In'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {firebaseUser && (
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#cfccc4] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-[#9e9b93] hover:text-[#f1efe9] hover:bg-white/8 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto custom-scroll">
          {!authReady ? (
            <p className="text-sm text-[#9e9b93] text-center py-8">Checking session...</p>
          ) : !firebaseUser ? (
            <div className="space-y-4">
              <p className="text-xs text-[#cfccc4] leading-relaxed">
                Sign in with the authorized Google account to create or delete openings in
                Firebase Firestore.
              </p>

              {authError && <p className="text-xs font-semibold text-[#f87171]">{authError}</p>}

              <button
                type="button"
                disabled={submittingAuth}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-xs font-bold text-[#151811] transition-colors cursor-pointer"
              >
                {submittingAuth ? 'Opening Sign-In...' : 'Sign In as Admin with Google'}
              </button>
            </div>
          ) : !isAdmin ? (
            <div className="space-y-4">
              <div className="p-3 rounded-md bg-[#1f1e1b] border border-white/10 text-xs text-[#cfccc4] leading-relaxed space-y-1">
                <p>
                  Signed in as:{' '}
                  <span className="font-mono text-[#f1efe9]">{firebaseUser.email}</span>
                </p>
                <p className="text-[#f87171] font-semibold">
                  This account does not have opening-editor permissions.
                </p>
                <p className="text-[#9e9b93]">
                  Please sign in with the authorized admin account ({ADMIN_EMAIL}).
                </p>
              </div>

              {authError && <p className="text-xs font-semibold text-[#f87171]">{authError}</p>}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={submittingAuth}
                  onClick={handleGoogleSignIn}
                  className="flex-1 py-2.5 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-xs font-bold text-[#151811] transition-colors cursor-pointer"
                >
                  Switch Account
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="py-2.5 px-4 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#cfccc4] transition-colors cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#1f1e1b] rounded-md border border-white/8 max-w-sm">
                <button
                  type="button"
                  onClick={() => setAdminTab('openings')}
                  className={`py-1.5 px-3 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                    adminTab === 'openings'
                      ? 'bg-[#35322d] text-[#f1efe9]'
                      : 'text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  Opening Studio
                </button>
                <button
                  type="button"
                  onClick={() => setAdminTab('players')}
                  className={`py-1.5 px-3 rounded-[4px] text-xs font-semibold transition-colors cursor-pointer ${
                    adminTab === 'players'
                      ? 'bg-[#35322d] text-[#f1efe9]'
                      : 'text-[#9e9b93] hover:text-[#f1efe9]'
                  }`}
                >
                  Players &amp; Elo
                </button>
              </div>

              {adminTab === 'players' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#cfccc4]">
                      Reset any player&apos;s Elo to 0 or manage player bans.
                    </p>
                    <button
                      type="button"
                      onClick={loadPlayers}
                      disabled={loadingPlayers}
                      className="px-2.5 py-1.5 rounded bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] cursor-pointer"
                    >
                      {loadingPlayers ? 'Loading...' : 'Refresh'}
                    </button>
                  </div>

                  {playerActionMsg && (
                    <p className="text-xs font-semibold text-[#81b64c]">{playerActionMsg}</p>
                  )}

                  {players.length === 0 ? (
                    <p className="text-xs text-[#7c7972] py-4">
                      {loadingPlayers ? 'Loading players...' : 'No registered players found.'}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[380px] overflow-y-auto custom-scroll pr-1">
                      {players.map((p) => {
                        const busy = busyPlayerKey === p.usernameKey;
                        return (
                          <div
                            key={p.usernameKey}
                            className="p-3 rounded-md bg-[#1f1e1b] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs tabular-nums"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-sm text-[#f1efe9] truncate">
                                  {p.username}
                                </span>
                                <span className="font-mono text-[#81b64c] font-bold">
                                  {p.elo} Elo
                                </span>
                                {p.banned && (
                                  <span className="text-[#f87171] font-semibold">BANNED</span>
                                )}
                              </div>
                              <p className="text-[#9e9b93] mt-0.5">
                                {p.wins}W · {p.losses}L · {p.draws}D
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={busy || (p.elo === 0 && p.wins === 0 && p.losses === 0)}
                                onClick={() => handleResetPlayerElo(p)}
                                className="px-3 py-1.5 rounded bg-[#312e2a] hover:bg-[#3d3934] disabled:opacity-40 text-xs font-semibold text-[#f1efe9] cursor-pointer whitespace-nowrap"
                              >
                                Reset Elo to 0
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleBan(p)}
                                className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                                  p.banned
                                    ? 'bg-[#81b64c] hover:bg-[#8ec557] text-[#151811]'
                                    : 'bg-[#492826] hover:bg-[#5c322f] text-[#fecaca]'
                                }`}
                              >
                                {p.banned ? 'Unban' : 'Ban'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-[310px_1fr] gap-6">
                  {/* Left: Interactive 7x7 Opening Recorder Board */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#f1efe9]">
                        {activeBranchIdx === 0 ? 'Main Line' : `Branch ${activeBranchIdx + 1}`}
                      </span>
                      <span
                        className={`font-semibold ${
                          addingAltMode
                            ? 'text-[#60a5fa]'
                            : markNextAsWildcard
                            ? 'text-[#fbbf24]'
                            : 'text-[#81b64c]'
                        }`}
                      >
                        Move {activeStepNumber} · {activeTurn === 'light' ? 'White' : 'Black'}
                        {addingAltMode ? ' (Alternative)' : markNextAsWildcard ? ' (Any)' : ''}
                      </span>
                    </div>

                    {addingAltMode && (
                      <div className="p-2 rounded bg-[#212b38] border border-[#60a5fa]/35 text-[11px] text-[#dbeafe] leading-snug">
                        Play extra alternative moves for Step {snapshots.length}. Click any
                        alternative pill on the right (or below) to continue a new branch from that
                        move.
                      </div>
                    )}

                    {markNextAsWildcard && !addingAltMode && (
                      <div className="p-2 rounded bg-[#353024] border border-[#f59e0b]/40 text-[11px] text-[#fde68a] leading-snug">
                        Wildcard Mode: Play a sample move so you can see the resulting position —
                        any move played on this turn will still match the opening.
                      </div>
                    )}

                    <div className="grid grid-cols-7 grid-rows-7 w-full aspect-square rounded-[5px] overflow-hidden ring-1 ring-black/40 select-none">
                      {Array.from({ length: BOARD_SIZE * BOARD_SIZE }).map((_, idx) => {
                        const r = Math.floor(idx / BOARD_SIZE);
                        const c = idx % BOARD_SIZE;
                        const isLight = (r + c) % 2 === 0;
                        const piece = activeBoard[r][c];
                        const isSelected = recSelected?.row === r && recSelected?.col === c;
                        const isTarget = targetMap.has(`${r},${c}`);
                        const isCapture = isTarget && piece !== null;

                        const isSavedAltTarget =
                          addingAltMode &&
                          recSelected !== null &&
                          activeAltOptions.some(
                            (o) =>
                              o.from.row === recSelected.row &&
                              o.from.col === recSelected.col &&
                              o.to.row === r &&
                              o.to.col === c
                          );

                        return (
                          <button
                            key={`${r}-${c}`}
                            type="button"
                            onClick={() => handleSquareClick(r, c)}
                            className="relative w-full h-full flex items-center justify-center cursor-pointer"
                            style={{
                              backgroundColor: isSelected
                                ? '#D8D458'
                                : isLight
                                ? '#EEEED2'
                                : '#769656',
                            }}
                          >
                            {c === 0 && (
                              <span
                                className="absolute top-[1px] left-[2px] text-[9px] font-bold leading-none pointer-events-none"
                                style={{ color: isLight ? '#769656' : '#EEEED2' }}
                              >
                                {RANKS[r]}
                              </span>
                            )}
                            {r === 6 && (
                              <span
                                className="absolute bottom-[1px] right-[2px] text-[9px] font-bold leading-none pointer-events-none"
                                style={{ color: isLight ? '#769656' : '#EEEED2' }}
                              >
                                {FILES[c]}
                              </span>
                            )}
                            {isSavedAltTarget && (
                              <div className="absolute inset-0 bg-[#3b82f6]/35 ring-inset ring-2 ring-[#60a5fa] pointer-events-none" />
                            )}
                            {piece && (
                              <div className="w-[82%] h-[82%] pointer-events-none">
                                <PieceIcon type={piece.type} side={piece.side} />
                              </div>
                            )}
                            {isTarget && !isCapture && (
                              <div className="absolute w-[30%] h-[30%] rounded-full bg-black/25 pointer-events-none" />
                            )}
                            {isCapture && (
                              <div className="absolute inset-[6%] rounded-full border-[3px] border-black/30 pointer-events-none" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Wildcard & Alternative Mode Controls */}
                    <div className="space-y-1.5">
                      {!addingAltMode ? (
                        <div className="grid grid-cols-[1fr_auto] gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMarkNextAsWildcard((v) => !v);
                              setRecSelected(null);
                            }}
                            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                              markNextAsWildcard
                                ? 'bg-[#f59e0b] text-[#151811] border-transparent'
                                : 'bg-[#353024] hover:bg-[#443d2d] border-[#f59e0b]/40 text-[#fbbf24]'
                            }`}
                          >
                            <SkipForward className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">
                              {markNextAsWildcard
                                ? 'Wildcard Active (Play Sample)'
                                : 'Make Move Optional'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={handleSkipWithoutSampleMove}
                            title="Skip this turn as wildcard without playing a sample move"
                            className="px-2.5 py-2 rounded-md bg-[#312e2a] hover:bg-[#3c3934] border border-white/10 text-[11px] font-semibold text-[#cfccc4] cursor-pointer whitespace-nowrap"
                          >
                            Skip Turn
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAddingAltMode(false);
                              setRecSelected(null);
                            }}
                            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#3b82f6] hover:bg-[#60a5fa] text-xs font-bold text-[#0f172a] transition-colors cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Finish Alternatives</span>
                          </button>

                          {lastAltChoice && (
                            <button
                              type="button"
                              onClick={() => handleBranchFromOption(snapshots.length - 1, lastAltChoice)}
                              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#263226] hover:bg-[#2f402f] border border-[#81b64c]/45 text-xs font-semibold text-[#b8e28f] transition-colors cursor-pointer"
                            >
                              <CornerDownRight className="w-3.5 h-3.5" />
                              <span>Continue Branch from {lastAltChoice.notation}</span>
                            </button>
                          )}
                        </div>
                      )}

                      {canAddAlternative && !addingAltMode && (
                        <button
                          type="button"
                          onClick={() => {
                            setMarkNextAsWildcard(false);
                            setAddingAltMode(true);
                            setRecSelected(null);
                          }}
                          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#212b38] hover:bg-[#2a3748] border border-[#60a5fa]/35 text-xs font-semibold text-[#93c5fd] transition-colors cursor-pointer"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>Add Alternative to Step {snapshots.length}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Right: Opening Form, Branch Selector & Saved List */}
                  <div className="space-y-4 min-w-0">
                    <div>
                      <label className="block text-xs font-semibold text-[#cfccc4] mb-1.5">
                        Opening Name
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={openingName}
                        onChange={(e) => setOpeningName(e.target.value)}
                        placeholder="e.g. Castle Defense"
                        className="w-full px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-sm text-[#f1efe9]"
                      />
                    </div>

                    {/* Branch Switcher */}
                    {branches.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {branches.map((_, idx) => (
                          <div
                            key={`branch-tab-${idx}`}
                            className={`inline-flex items-center rounded border text-[11px] font-semibold ${
                              activeBranchIdx === idx
                                ? 'bg-[#33362c] border-[#81b64c] text-[#f1efe9]'
                                : 'bg-[#1f1e1b] border-white/10 text-[#9e9b93]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setActiveBranchIdx(idx);
                                setAddingAltMode(false);
                                setRecSelected(null);
                              }}
                              className="px-2 py-1 flex items-center gap-1 cursor-pointer"
                            >
                              <GitBranch className="w-3 h-3" />
                              <span>{idx === 0 ? 'Main Line' : `Branch ${idx + 1}`}</span>
                            </button>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteBranch(idx)}
                                title="Delete branch"
                                className="pr-1.5 text-[#9e9b93] hover:text-[#f87171] cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-semibold text-[#cfccc4]">
                          Move Sequence ({snapshots.length} steps)
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={snapshots.length === 0}
                            onClick={handlePopStep}
                            className="px-2 py-1 rounded bg-[#312e2a] hover:bg-[#3c3934] disabled:opacity-35 text-[11px] font-semibold text-[#e2dfd7] cursor-pointer"
                          >
                            Undo Step
                          </button>
                          <button
                            type="button"
                            disabled={snapshots.length === 0 && branches.length === 1}
                            onClick={handleResetBuilder}
                            className="p-1 rounded bg-[#312e2a] hover:bg-[#3c3934] disabled:opacity-35 text-[#e2dfd7] cursor-pointer"
                            title="Reset"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="min-h-[76px] max-h-[165px] overflow-y-auto custom-scroll p-2.5 rounded-md bg-[#1b1a17] border border-white/10 text-xs font-mono tabular-nums space-y-1.5">
                        {snapshots.length === 0 ? (
                          <span className="font-sans text-[#7c7972]">
                            No moves recorded yet. Play moves on the left board to begin.
                          </span>
                        ) : (
                          snapshots.map((snap, idx) => {
                            const opts =
                              snap.step.kind === 'move'
                                ? snap.step.options && snap.step.options.length > 0
                                  ? snap.step.options
                                  : snap.step.from && snap.step.to && snap.step.notation
                                  ? [
                                      {
                                        notation: snap.step.notation,
                                        from: snap.step.from,
                                        to: snap.step.to,
                                      },
                                    ]
                                  : []
                                : [];

                            return (
                              <div
                                key={idx}
                                className={`space-y-1 ${
                                  snap.step.kind === 'any'
                                    ? 'text-[#fbbf24]'
                                    : addingAltMode && idx === snapshots.length - 1
                                    ? 'text-[#93c5fd]'
                                    : 'text-[#e2dfd7]'
                                }`}
                              >
                                <div className="flex items-baseline gap-2">
                                  <span className="text-[#7c7972] shrink-0">
                                    {idx + 1}. {snap.turn === 'light' ? 'W' : 'B'}
                                  </span>
                                  <span className="break-words">{formatStepSummary(snap.step)}</span>
                                </div>
                                {opts.length > 1 && (
                                  <div className="flex flex-wrap gap-1 pl-8">
                                    {opts.slice(1).map((altOpt, altIdx) => (
                                      <button
                                        key={`${altOpt.notation}-${altIdx}`}
                                        type="button"
                                        onClick={() => handleBranchFromOption(idx, altOpt)}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#212b38] hover:bg-[#2a3748] border border-[#60a5fa]/35 text-[10px] font-sans font-semibold text-[#93c5fd] cursor-pointer"
                                      >
                                        <CornerDownRight className="w-2.5 h-2.5" />
                                        <span>Branch {altOpt.notation}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={saving || addingAltMode}
                        onClick={handleSaveOpening}
                        className="w-full mt-2.5 py-2.5 px-4 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-xs font-bold text-[#151811] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {saving ? 'Saving to Firebase...' : 'Save Opening'}
                      </button>

                      {saveError && (
                        <p className="text-xs font-semibold text-[#f87171] mt-2">{saveError}</p>
                      )}
                    </div>

                    {/* Saved Openings List */}
                    <div className="pt-3 border-t border-white/10">
                      <p className="text-xs font-semibold text-[#cfccc4] mb-2">
                        Saved Openings ({openings.length})
                      </p>
                      {openings.length === 0 ? (
                        <p className="text-xs text-[#7c7972]">No saved openings yet.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-[160px] overflow-y-auto custom-scroll pr-1">
                          {openings.map((op) => {
                            const lineCount = 1 + (op.variants?.length ?? 0);
                            return (
                              <div
                                key={op.id}
                                className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[#f1efe9] truncate">
                                    {op.name}
                                    {lineCount > 1 && (
                                      <span className="ml-2 font-mono font-normal text-[11px] text-[#81b64c]">
                                        ({lineCount} lines)
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-[11px] font-mono text-[#9e9b93] truncate mt-0.5 tabular-nums">
                                    {op.steps
                                      .map((s, i) => `${i + 1}. ${formatStepSummary(s)}`)
                                      .join('  ')}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOpening(op.id)}
                                  title="Delete"
                                  className="p-1.5 rounded text-[#9e9b93] hover:text-[#f87171] hover:bg-white/6 shrink-0 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
