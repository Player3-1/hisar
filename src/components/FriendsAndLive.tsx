import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  Radio,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  acceptFriendRequest,
  fetchProfilesByKeys,
  getOtherUserFromFriendship,
  removeFriendship,
  sendFriendRequest,
} from '../services/friends';
import { RankedRoomDoc } from '../services/rankedMultiplayer';
import { FriendshipDoc, PlayerProfile, PlayerSession } from '../types/game';

interface FriendsAndLiveProps {
  playerSession: PlayerSession | null;
  friendships: FriendshipDoc[];
  activeRooms: RankedRoomDoc[];
  onWatchRoom: (roomId: string) => void;
  onOpenSignIn: () => void;
  onBackToPlay: () => void;
}

export const FriendsAndLive: React.FC<FriendsAndLiveProps> = ({
  playerSession,
  friendships,
  activeRooms,
  onWatchRoom,
  onOpenSignIn,
  onBackToPlay,
}) => {
  const [targetUsername, setTargetUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyPairId, setBusyPairId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Record<string, PlayerProfile>>({});

  const myKey = playerSession?.profile.usernameKey ?? '';

  const { incoming, outgoing, accepted } = useMemo(() => {
    const inc: FriendshipDoc[] = [];
    const out: FriendshipDoc[] = [];
    const acc: FriendshipDoc[] = [];
    for (const f of friendships) {
      if (f.status === 'accepted') {
        acc.push(f);
      } else if (f.requesterKey === myKey) {
        out.push(f);
      } else {
        inc.push(f);
      }
    }
    return { incoming: inc, outgoing: out, accepted: acc };
  }, [friendships, myKey]);

  const activeRoomByPlayerKey = useMemo(() => {
    const map = new Map<string, RankedRoomDoc>();
    for (const room of activeRooms) {
      if (!room.lightIsBot) map.set(room.lightKey, room);
      if (!room.darkIsBot) map.set(room.darkKey, room);
    }
    return map;
  }, [activeRooms]);

  useEffect(() => {
    if (!myKey || friendships.length === 0) {
      setProfiles({});
      return;
    }
    const keys = friendships.map((f) => getOtherUserFromFriendship(f, myKey).key);
    let cancelled = false;
    fetchProfilesByKeys(keys).then((loaded) => {
      if (!cancelled) setProfiles(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [friendships, myKey]);

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerSession) {
      onOpenSignIn();
      return;
    }
    const trimmed = targetUsername.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await sendFriendRequest(playerSession, trimmed);
      if (res.status === 'sent') {
        setFeedback({ kind: 'ok', text: `Friend request sent to ${res.targetName}.` });
        setTargetUsername('');
      } else if (res.status === 'accepted') {
        setFeedback({ kind: 'ok', text: `You and ${res.targetName} are now friends!` });
        setTargetUsername('');
      } else if (res.status === 'already_friends') {
        setFeedback({ kind: 'err', text: `${res.targetName} is already on your friends list.` });
      } else {
        setFeedback({ kind: 'err', text: `Request already pending for ${res.targetName}.` });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not send friend request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccept = async (f: FriendshipDoc) => {
    if (!playerSession) return;
    setBusyPairId(f.id);
    setFeedback(null);
    try {
      await acceptFriendRequest(playerSession, f);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to accept request.',
      });
    } finally {
      setBusyPairId(null);
    }
  };

  const handleRemove = async (f: FriendshipDoc) => {
    if (!playerSession) return;
    setBusyPairId(f.id);
    setFeedback(null);
    try {
      await removeFriendship(playerSession, f.id);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to update friendship.',
      });
    } finally {
      setBusyPairId(null);
    }
  };

  return (
    <section className="w-full max-w-[920px] space-y-5">
      {/* Header */}
      <div className="bg-[#272522] border border-white/10 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#9e9b93]">
            <Users className="w-3.5 h-3.5 text-[#81b64c]" />
            <span>Community · Friends &amp; Live Spectating</span>
          </div>
          <h1 className="text-xl font-extrabold text-[#f1efe9] tracking-tight mt-1">
            Friends &amp; Live Matches
          </h1>
        </div>
        <button
          type="button"
          onClick={onBackToPlay}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#312e2a] hover:bg-[#3d3934] text-xs font-semibold text-[#e2dfd7] border border-white/10 cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Board</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Live Ranked Matches */}
        <div className="bg-[#272522] border border-white/10 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#81b64c]" />
              <h2 className="text-sm font-bold text-[#f1efe9]">Live Ranked Matches</h2>
            </div>
            <span className="text-xs font-mono text-[#9e9b93] tabular-nums">
              {activeRooms.length} live
            </span>
          </div>

          {activeRooms.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-sm font-semibold text-[#cfccc4]">No live matches right now</p>
              <p className="text-xs text-[#7c7972]">
                Active Ranked games appear here in real time so you can watch every move.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto custom-scroll pr-1">
              {activeRooms.map((room) => (
                <div
                  key={room.id}
                  className="p-3.5 rounded-md bg-[#1f1e1b] border border-white/8 hover:border-white/20 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="w-2 h-2 rounded-full bg-[#e8e3d6] shrink-0" />
                      <span className="font-bold text-[#f1efe9] truncate">{room.lightName}</span>
                      <span className="font-mono text-[#9e9b93] tabular-nums shrink-0">
                        {room.lightElo}
                      </span>
                      {room.lightIsBot && (
                        <span className="text-[10px] font-semibold uppercase px-1 py-0.5 rounded bg-white/8 text-[#9e9b93] shrink-0">
                          Bot
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="w-2 h-2 rounded-full bg-[#3c3832] border border-white/30 shrink-0" />
                      <span className="font-bold text-[#f1efe9] truncate">{room.darkName}</span>
                      <span className="font-mono text-[#9e9b93] tabular-nums shrink-0">
                        {room.darkElo}
                      </span>
                      {room.darkIsBot && (
                        <span className="text-[10px] font-semibold uppercase px-1 py-0.5 rounded bg-white/8 text-[#9e9b93] shrink-0">
                          Bot
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#7c7972] tabular-nums pt-0.5">
                      {room.moves.length} {room.moves.length === 1 ? 'ply' : 'plies'} ·{' '}
                      {room.turn === 'light' ? 'White to move' : 'Black to move'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onWatchRoom(room.id)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-[#151811] text-xs font-bold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Watch Live</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Friends Panel */}
        <div className="bg-[#272522] border border-white/10 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#81b64c]" />
              <h2 className="text-sm font-bold text-[#f1efe9]">Friends</h2>
            </div>
            {playerSession && (
              <span className="text-xs font-mono text-[#9e9b93] tabular-nums">
                {accepted.length} friends
              </span>
            )}
          </div>

          {!playerSession ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm font-semibold text-[#cfccc4]">
                Sign in to add friends &amp; follow their games
              </p>
              <p className="text-xs text-[#7c7972] max-w-[300px] mx-auto">
                You can still watch any live Ranked match as a guest from the list on the left.
              </p>
              <button
                type="button"
                onClick={onOpenSignIn}
                className="px-4 py-2 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-[#151811] text-xs font-bold cursor-pointer"
              >
                Sign In / Register
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Add Friend Form */}
              <form onSubmit={handleAddFriend} className="space-y-2">
                <label className="block text-xs font-semibold text-[#cfccc4]">
                  Add by username
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={targetUsername}
                    onChange={(e) => setTargetUsername(e.target.value)}
                    placeholder="Exact username (e.g. hisar_pro)"
                    maxLength={24}
                    className="flex-1 min-w-0 px-3 py-2 rounded-md bg-[#1b1a17] border border-white/15 focus:border-[#81b64c] focus:outline-none text-xs text-[#f1efe9]"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !targetUsername.trim()}
                    className="px-3.5 py-2 rounded-md bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-[#151811] text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {submitting ? 'Sending...' : 'Add Friend'}
                  </button>
                </div>
                {feedback && (
                  <p
                    className={`text-xs font-semibold ${
                      feedback.kind === 'ok' ? 'text-[#81b64c]' : 'text-[#f87171]'
                    }`}
                  >
                    {feedback.text}
                  </p>
                )}
              </form>

              {/* Incoming Requests */}
              {incoming.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/8">
                  <h3 className="text-xs font-bold text-[#f59e0b]">
                    Incoming Requests ({incoming.length})
                  </h3>
                  <div className="space-y-1.5">
                    {incoming.map((f) => {
                      const other = getOtherUserFromFriendship(f, myKey);
                      const busy = busyPairId === f.id;
                      const prof = profiles[other.key];
                      return (
                        <div
                          key={f.id}
                          className="p-2.5 rounded-md bg-[#1f1e1b] border border-[#f59e0b]/30 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#f1efe9] truncate">
                              {prof?.username ?? other.name}
                            </p>
                            <p className="text-[11px] font-mono text-[#9e9b93] tabular-nums">
                              {prof ? `${prof.elo} Elo` : 'Wants to be friends'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAccept(f)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#81b64c] hover:bg-[#8ec557] disabled:opacity-50 text-[#151811] text-[11px] font-bold cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Accept</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemove(f)}
                              title="Decline"
                              className="p-1.5 rounded bg-[#312e2a] hover:bg-[#492826] disabled:opacity-50 text-[#cfccc4] hover:text-[#ffb4ae] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Accepted Friends */}
              <div className="space-y-2 pt-2 border-t border-white/8">
                <h3 className="text-xs font-bold text-[#cfccc4]">
                  Friends List ({accepted.length})
                </h3>
                {accepted.length === 0 ? (
                  <p className="text-xs text-[#7c7972] py-2">
                    No friends added yet. Add a player by username or directly from the Ranked leaderboard.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-[260px] overflow-y-auto custom-scroll pr-1">
                    {accepted.map((f) => {
                      const other = getOtherUserFromFriendship(f, myKey);
                      const prof = profiles[other.key];
                      const liveRoom = activeRoomByPlayerKey.get(other.key);
                      const busy = busyPairId === f.id;
                      return (
                        <div
                          key={f.id}
                          className="p-2.5 rounded-md bg-[#1f1e1b] border border-white/8 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {liveRoom && (
                                <span
                                  className="w-2 h-2 rounded-full bg-[#81b64c] shrink-0"
                                  title="Playing live Ranked match"
                                />
                              )}
                              <p className="text-xs font-bold text-[#f1efe9] truncate">
                                {prof?.username ?? other.name}
                              </p>
                            </div>
                            <p className="text-[11px] font-mono text-[#9e9b93] tabular-nums mt-0.5">
                              {prof
                                ? `${prof.elo} Elo · ${prof.wins}W/${prof.losses}L/${prof.draws}D`
                                : `@${other.key}`}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {liveRoom && (
                              <button
                                type="button"
                                onClick={() => onWatchRoom(liveRoom.id)}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#81b64c] hover:bg-[#8ec557] text-[#151811] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Live · Watch</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemove(f)}
                              title="Remove friend"
                              className="p-1.5 rounded bg-[#312e2a] hover:bg-[#492826] disabled:opacity-50 text-[#9e9b93] hover:text-[#ffb4ae] cursor-pointer"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Outgoing Requests */}
              {outgoing.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/8">
                  <h3 className="text-xs font-bold text-[#9e9b93]">
                    Sent Requests ({outgoing.length})
                  </h3>
                  <div className="space-y-1.5">
                    {outgoing.map((f) => {
                      const other = getOtherUserFromFriendship(f, myKey);
                      const busy = busyPairId === f.id;
                      const prof = profiles[other.key];
                      return (
                        <div
                          key={f.id}
                          className="px-2.5 py-2 rounded-md bg-[#1f1e1b] border border-white/6 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-[#cfccc4] truncate">
                            {prof?.username ?? other.name}{' '}
                            <span className="text-[11px] text-[#7c7972]">· Pending</span>
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemove(f)}
                            title="Cancel request"
                            className="p-1 rounded hover:bg-[#492826] disabled:opacity-50 text-[#9e9b93] hover:text-[#ffb4ae] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
