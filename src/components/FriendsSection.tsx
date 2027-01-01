import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Check, Search, UserPlus, Users, X } from 'lucide-react';
import { Profile } from '../types';
import { useLanguage } from './LanguageContext';

interface FriendsSectionProps {
  user: Profile;
  authToken: string;
  onShowToast: (message: string, type: 'success' | 'error') => void;
  onViewProfile?: (userId: string) => void;
}

type FriendsView = 'suggestions' | 'friends' | 'requests';
type FriendAction = 'send' | 'cancel' | 'accept' | 'decline';

export const FriendsSection: React.FC<FriendsSectionProps> = ({
  user,
  authToken,
  onShowToast,
  onViewProfile,
}) => {
  const { language } = useLanguage();
  const isSomali = language === 'so';
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [view, setView] = useState<FriendsView>('suggestions');
  const [search, setSearch] = useState('');
  const [busyProfileId, setBusyProfileId] = useState<string | null>(null);

  const loadProfiles = async () => {
    if (!authToken) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(false);
    try {
      const response = await axios.get<Profile[]>('/api/profiles', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setProfiles((Array.isArray(response.data) ? response.data : []).filter(profile => profile.id !== user.id));
    } catch (error) {
      console.error('Error loading friends and suggestions:', error);
      setLoadError(true);
      onShowToast(isSomali ? 'Saaxiibbada lama soo rari karin.' : 'Could not load friends.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfiles();
  }, [authToken, user.id]);

  const incomingRequests = useMemo(
    () => profiles.filter(profile => profile.friendshipState === 'received'),
    [profiles],
  );
  const friends = useMemo(
    () => profiles.filter(profile => profile.friendshipState === 'friends'),
    [profiles],
  );
  const displayedProfiles = useMemo(() => {
    const source = view === 'friends'
      ? friends
      : profiles.filter(profile => profile.friendshipState !== 'received' && profile.friendshipState !== 'friends');
    const query = search.trim().toLocaleLowerCase();
    return query
      ? source.filter(profile => `${profile.first_name} ${profile.last_name}`.toLocaleLowerCase().includes(query))
      : source;
  }, [friends, profiles, search, view]);

  const runFriendAction = async (profile: Profile, action: FriendAction) => {
    setBusyProfileId(profile.id);
    try {
      const response = await axios.post(`/api/profiles/${profile.id}/friend`, { action }, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const returnedState = response.data?.state;
      const nextState = returnedState === 'sent' || returnedState === 'friends' || returnedState === 'none'
        ? returnedState
        : ({ send: 'sent', cancel: 'none', accept: 'friends', decline: 'none' } satisfies Record<FriendAction, NonNullable<Profile['friendshipState']>>)[action];
      setProfiles(previous => previous.map(item => item.id === profile.id
        ? { ...item, friendshipState: nextState }
        : item
      ));
      const messages: Record<FriendAction, string> = isSomali
        ? {
            send: 'Codsiga saaxiibtinimada waa la diray.',
            cancel: 'Codsiga waa la joojiyay.',
            accept: 'Saaxiibtinimada waa la xaqiijiyay.',
            decline: 'Codsiga waa la diiday.',
          }
        : {
            send: 'Friend request sent.',
            cancel: 'Friend request cancelled.',
            accept: 'Friend request accepted.',
            decline: 'Friend request declined.',
          };
      onShowToast(messages[action], 'success');
    } catch (error) {
      console.error(`Error handling friend action "${action}":`, error);
      const responseData = axios.isAxiosError(error)
        ? error.response?.data as { error?: string; state?: string } | undefined
        : undefined;
      if (responseData?.state === 'sent' || responseData?.state === 'friends' || responseData?.state === 'none') {
        setProfiles(previous => previous.map(item => item.id === profile.id
          ? { ...item, friendshipState: responseData.state as NonNullable<Profile['friendshipState']> }
          : item
        ));
      }
      if (axios.isAxiosError(error) && error.response?.status === 400 && responseData?.state === 'sent') {
        onShowToast(isSomali ? 'Codsi saaxiibtinimo hore ayaa loo diray.' : 'A friend request is already pending.', 'success');
        return;
      }
      if (axios.isAxiosError(error) && error.response?.status === 400 && responseData?.state === 'friends') {
        onShowToast(isSomali ? 'Qofkani hore ayuu saaxiib kuugu yahay.' : 'You are already friends.', 'success');
        return;
      }
      onShowToast(
        responseData?.error || (isSomali ? 'Codsiga saaxiibtinimada wuu fashilmay.' : 'Friend request failed.'),
        'error',
      );
    } finally {
      setBusyProfileId(null);
    }
  };

  const avatar = (profile: Profile, size = 'h-20 w-20') => {
    const imageUrl = profile.avatar && /^(https?:|\/|data:image)/i.test(profile.avatar)
      ? profile.avatar
      : null;
    const initials = `${profile.first_name?.[0] || ''}${profile.last_name?.[0] || ''}`.toUpperCase() || 'U';
    return imageUrl ? (
      <img
        src={imageUrl}
        alt=""
        className={`${size} shrink-0 rounded-full object-cover`}
        referrerPolicy="no-referrer"
      />
    ) : (
      <div className={`${size} shrink-0 rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100 flex items-center justify-center font-bold`}>
        {initials}
      </div>
    );
  };

  const requestCard = (profile: Profile) => (
    <article key={profile.id} className="flex items-center gap-3 border-b border-[var(--sl-border-subtle)] bg-[var(--sl-bg-card)] p-4 last:border-b-0">
      <button type="button" onClick={() => onViewProfile?.(profile.id)} aria-label={isSomali ? 'Fur profile-ka' : 'Open profile'}>
        {avatar(profile)}
      </button>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onViewProfile?.(profile.id)} className="block truncate text-left text-base font-semibold text-[var(--sl-text)]">
          {profile.first_name} {profile.last_name}
        </button>
        <p className="mt-1 text-xs text-[var(--sl-text-muted)]">
          {isSomali ? 'Codsi saaxiibtinimo' : 'Friend request'}
        </p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busyProfileId === profile.id}
            onClick={() => void runFriendAction(profile, 'accept')}
            className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Check size={16} className="mr-1 inline" />{isSomali ? 'Xaqiiji' : 'Confirm'}
          </button>
          <button
            type="button"
            disabled={busyProfileId === profile.id}
            onClick={() => void runFriendAction(profile, 'decline')}
            className="flex-1 rounded-lg bg-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-300 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600 disabled:opacity-50"
          >
            <X size={15} className="mr-1 inline" />{isSomali ? 'Tirtir' : 'Delete'}
          </button>
        </div>
      </div>
    </article>
  );

  const personCard = (profile: Profile) => {
    const state = profile.friendshipState || 'none';
    return (
      <article key={profile.id} className="flex items-center gap-3 border-b border-[var(--sl-border-subtle)] bg-[var(--sl-bg-card)] p-4 last:border-b-0">
        <button type="button" onClick={() => onViewProfile?.(profile.id)} aria-label={isSomali ? 'Fur profile-ka' : 'Open profile'}>
          {avatar(profile, 'h-16 w-16')}
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onViewProfile?.(profile.id)} className="block truncate text-left text-base font-semibold text-[var(--sl-text)]">
            {profile.first_name} {profile.last_name}
          </button>
          <p className="mt-1 text-xs text-[var(--sl-text-muted)]">
            {state === 'friends'
              ? (isSomali ? 'Saaxiibkaa' : 'Your friend')
              : state === 'sent'
                ? (isSomali ? 'Codsi waa la diray' : 'Request sent')
                : (isSomali ? 'Dad aad taqaan karto' : 'People you may know')}
          </p>
        </div>
        {view === 'friends' ? (
          <Users size={20} className="shrink-0 text-blue-600" aria-hidden="true" />
        ) : (
          <button
            type="button"
            disabled={busyProfileId === profile.id}
            onClick={() => void runFriendAction(profile, state === 'sent' ? 'cancel' : 'send')}
            className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60 ${
              state === 'sent'
                ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            <UserPlus size={16} className="mr-1 inline" />
            {state === 'sent'
              ? (isSomali ? 'Jooji codsiga' : 'Cancel request')
              : (isSomali ? 'Ku dar' : 'Add friend')}
          </button>
        )}
      </article>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl pb-24">
      <div className="border-b border-[var(--sl-border)] bg-[var(--sl-bg)] px-4 py-3">
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setView('suggestions')}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${view === 'suggestions' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : 'bg-[var(--sl-bg-muted)] text-[var(--sl-text)]'}`}
          >
            {isSomali ? 'Talooyin' : 'Suggestions'}
          </button>
          <button
            type="button"
            onClick={() => setView('friends')}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${view === 'friends' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : 'bg-[var(--sl-bg-muted)] text-[var(--sl-text)]'}`}
          >
            {isSomali ? 'Saaxiibbadaada' : 'Your friends'}
          </button>
          <button
            type="button"
            onClick={() => setView('requests')}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${view === 'requests' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : 'bg-[var(--sl-bg-muted)] text-[var(--sl-text)]'}`}
          >
            {isSomali ? `Codsiyo ${incomingRequests.length}` : `Requests ${incomingRequests.length}`}
          </button>
        </div>
        <label className="mt-3 flex items-center gap-2 rounded-full bg-[var(--sl-bg-muted)] px-3 py-2 text-[var(--sl-text-muted)]">
          <Search size={17} />
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={isSomali ? 'Raadi saaxiibbo' : 'Search friends'}
            className="w-full bg-transparent text-sm text-[var(--sl-text)] outline-none placeholder:text-[var(--sl-text-muted)]"
          />
        </label>
      </div>

      <div className="mt-4 overflow-hidden border-y border-[var(--sl-border-subtle)] bg-[var(--sl-bg-card)]">
        {loading ? (
          <div className="space-y-4 p-4" aria-label={isSomali ? 'Saaxiibbada waa la soo rarayaa' : 'Loading friends'}>
            {[0, 1, 2].map(item => (
              <div key={item} className="flex animate-pulse items-center gap-3">
                <div className="h-16 w-16 rounded-full bg-[var(--sl-bg-muted)]" />
                <div className="flex-1 space-y-2"><div className="h-4 w-2/3 rounded bg-[var(--sl-bg-muted)]" /><div className="h-3 w-1/3 rounded bg-[var(--sl-bg-muted)]" /></div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="p-6 text-center">
            <p className="text-sm text-[var(--sl-text-secondary)]">{isSomali ? 'Saaxiibbada lama soo rari karin.' : 'Friends could not be loaded.'}</p>
            <button type="button" onClick={() => void loadProfiles()} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
              {isSomali ? 'Isku day mar kale' : 'Try again'}
            </button>
          </div>
        ) : (
          <>
            {view !== 'friends' && (
              <section>
                <div className="flex items-center justify-between px-4 py-4">
                  <h2 className="text-lg font-bold text-[var(--sl-text)]">
                    {isSomali ? 'Codsiyada saaxiibtinimada' : 'Friend Requests'} <span className="text-red-600">{incomingRequests.length || ''}</span>
                  </h2>
                  <button type="button" onClick={() => setView('requests')} className="text-sm font-semibold text-blue-600">
                    {isSomali ? 'Dhammaan eeg' : 'See all'}
                  </button>
                </div>
                {incomingRequests.length ? incomingRequests.map(requestCard) : (
                  <p className="px-4 pb-4 text-sm text-[var(--sl-text-muted)]">
                    {isSomali ? 'Ma jiraan codsiyo cusub.' : 'No pending friend requests.'}
                  </p>
                )}
              </section>
            )}

            {view !== 'requests' && (
              <section className="border-t border-[var(--sl-border-subtle)]">
                <h2 className="px-4 py-4 text-lg font-bold text-[var(--sl-text)]">
                  {view === 'friends'
                    ? (isSomali ? 'Saaxiibbadaada' : 'Your friends')
                    : (isSomali ? 'Dad aad taqaan karto' : 'People you may know')}
                </h2>
                {displayedProfiles.length ? displayedProfiles.map(personCard) : (
                  <p className="px-4 pb-5 text-sm text-[var(--sl-text-muted)]">
                    {view === 'friends'
                      ? (isSomali ? 'Liiska saaxiibbadu weli waa madhan yahay.' : 'Your friends list is empty.')
                      : (isSomali ? 'Talooyin lama helin.' : 'No suggestions found.')}
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default FriendsSection;
