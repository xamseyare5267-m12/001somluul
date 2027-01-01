/**
 * Phase 4 — Client Scale Path
 * Prefer /api/scale/* when the server reports scaleMode + repos enabled.
 * Falls back to legacy routes automatically.
 */
import axios from './apiClient';

export type ScaleStatus = {
  scaleMode: boolean;
  supabaseConfigured: boolean;
  postsRepo: boolean;
  messagesRepo: boolean;
  profilesRepo: boolean;
  webrtcRepo: boolean;
  notificationsRepo: boolean;
  redisConfigured: boolean;
  turnConfigured: boolean;
  cdnBase: string | null;
};

let cachedStatus: ScaleStatus | null = null;
let statusFetchedAt = 0;
let statusPromise: Promise<ScaleStatus | null> | null = null;

const STATUS_TTL_MS = 60_000;

export async function getScaleStatus(force = false): Promise<ScaleStatus | null> {
  const now = Date.now();
  if (!force && cachedStatus && now - statusFetchedAt < STATUS_TTL_MS) {
    return cachedStatus;
  }
  if (!force && statusPromise) return statusPromise;

  statusPromise = (async () => {
    try {
      const res = await axios.get('/api/scale/status', { timeout: 8000 });
      cachedStatus = res.data as ScaleStatus;
      statusFetchedAt = Date.now();
      return cachedStatus;
    } catch {
      cachedStatus = null;
      statusFetchedAt = Date.now();
      return null;
    } finally {
      statusPromise = null;
    }
  })();

  return statusPromise;
}

export function isPostsScale(s: ScaleStatus | null): boolean {
  return !!(s?.scaleMode && s.postsRepo);
}
export function isMessagesScale(s: ScaleStatus | null): boolean {
  return !!(s?.scaleMode && s.messagesRepo);
}
export function isWebrtcScale(s: ScaleStatus | null): boolean {
  return !!(s?.scaleMode && s.webrtcRepo);
}

/** Map scale post row → UI Post-ish shape */
export function mapScalePost(row: any): any {
  if (!row) return row;
  const author = row.author || {};
  const authorId = author.id || row.author_id || row.authorId;
  const authorName = author.name ||
    `${author.first_name || row.author_first_name || ''} ${author.last_name || row.author_last_name || ''}`.trim();
  return {
    ...row,
    id: row.id,
    authorId: row.author_id || row.authorId,
    author: {
      ...author,
      id: authorId,
      name: authorName,
      handle: author.handle || author.username || row.author_username || '',
      avatar: author.avatar || row.author_avatar || null,
      isFollowing: typeof author.isFollowing === 'boolean'
        ? author.isFollowing
        : typeof row.author_is_following === 'boolean'
          ? row.author_is_following
          : undefined,
    },
    content: row.content || '',
    mediaType: row.media_type || row.mediaType || 'text',
    media_type: row.media_type || row.mediaType || 'text',
    mediaUrl: row.media_url || row.mediaUrl || null,
    media_url: row.media_url || row.mediaUrl || null,
    mediaList: row.media_list || row.mediaList || [],
    media_list: row.media_list || row.mediaList || [],
    shares: row.shares || 0,
    isPinned: row.is_pinned || row.isPinned || false,
    is_pinned: row.is_pinned || row.isPinned || false,
    created_at: row.created_at || row.createdAt,
    createdAt: row.created_at || row.createdAt,
    reactions: row.reactions || {},
    comments: row.comments || [],
  };
}

export async function fetchSavedPostIds(): Promise<string[]> {
  const res = await axios.get('/api/posts/saved', { timeout: 15000 });
  if (!Array.isArray(res.data?.postIds)) {
    throw new Error('Saved posts response was invalid.');
  }
  return res.data.postIds.filter((id: unknown): id is string => typeof id === 'string');
}

export async function setPostSaved(postId: string, isSaved: boolean): Promise<boolean> {
  const res = await axios.put(`/api/posts/${encodeURIComponent(postId)}/save`, { isSaved });
  if (typeof res.data?.isSaved !== 'boolean') {
    throw new Error('Saved post update response was invalid.');
  }
  return res.data.isSaved;
}

export async function setProfileFollowing(profileId: string, isFollowing: boolean): Promise<any> {
  const status = await getScaleStatus();
  const encodedId = encodeURIComponent(profileId);

  if (status?.scaleMode && status.profilesRepo) {
    const url = `/api/scale/follow/${encodedId}`;
    const res = isFollowing
      ? await axios.post(url, {})
      : await axios.delete(url);
    if (res.data?.isFollowing !== isFollowing) {
      throw new Error('Follow update response was invalid.');
    }
    return res.data;
  }

  const res = await axios.post(`/api/profiles/${encodedId}/follow`, { following: isFollowing });
  if (typeof res.data?.isFollowing !== 'boolean') {
    throw new Error('Follow update response was invalid.');
  }
  return res.data;
}

export async function fetchProfileFollowState(profileId: string): Promise<any | null> {
  const status = await getScaleStatus();
  if (!status?.scaleMode || !status.profilesRepo) return null;

  const res = await axios.get(`/api/scale/follow/${encodeURIComponent(profileId)}`);
  if (typeof res.data?.isFollowing !== 'boolean') {
    throw new Error('Follow state response was invalid.');
  }
  return res.data;
}

export async function fetchFeedPosts(params?: {
  page?: number;
  limit?: number;
  before?: string;
  authorId?: string;
}): Promise<{ list: any[]; hasMore: boolean; usedScale: boolean }> {
  const status = await getScaleStatus();
  if (isPostsScale(status)) {
    try {
      const res = await axios.get('/api/scale/feed', {
        params: {
          before: params?.before,
          authorId: params?.authorId,
          limit: params?.limit || 30,
          ranked: 0,
        },
        timeout: 45000,
      });
      const posts = Array.isArray(res.data?.posts) ? res.data.posts.map(mapScalePost) : [];
      return { list: posts, hasMore: posts.length >= (params?.limit || 30), usedScale: true };
    } catch {
      /* fall through to legacy */
    }
  }
  const res = await axios.get('/api/posts', {
    params: { page: params?.page || 1, limit: params?.limit || 30 },
    timeout: 45000,
  });
  const data = res.data;
  if (Array.isArray(data)) return { list: data, hasMore: false, usedScale: false };
  if (data?.posts) return { list: data.posts, hasMore: !!data.hasMore, usedScale: false };
  if (data?.data) return { list: data.data, hasMore: !!data.hasMore, usedScale: false };
  return { list: [], hasMore: false, usedScale: false };
}

export async function createFeedPost(payload: Record<string, unknown>): Promise<{ post: any; usedScale: boolean }> {
  const status = await getScaleStatus();
  if (isPostsScale(status)) {
    try {
      const body = {
        content: payload.content || payload.text || '',
        mediaType: payload.mediaType || payload.media_type || 'text',
        mediaUrl: payload.mediaUrl || payload.media_url || null,
        mediaList: payload.mediaList || payload.media_list || [],
        visibility: payload.visibility || 'public',
      };
      const res = await axios.post('/api/scale/posts', body, { timeout: 45000 });
      return { post: mapScalePost(res.data?.post || res.data), usedScale: true };
    } catch {
      /* fall through */
    }
  }
  const res = await axios.post('/api/posts', payload, { timeout: 45000 });
  return { post: res.data, usedScale: false };
}

export async function reactToPost(postId: string, reaction = 'like'): Promise<any> {
  const status = await getScaleStatus();
  if (isPostsScale(status)) {
    try {
      const res = await axios.post(`/api/scale/posts/${postId}/react`, { reaction, type: reaction });
      return res.data;
    } catch {
      /* fall through to legacy */
    }
  }
  // Legacy endpoint expects { type: 'like' | 'love' | ... } in the body
  const res = await axios.post(`/api/posts/${postId}/like`, { type: reaction || 'like' });
  return res.data;
}

export async function commentOnPost(postId: string, content: string, parentId?: string): Promise<any> {
  const extractComment = (data: any) => data?.comment || (
    Array.isArray(data?.comments) ? data.comments[data.comments.length - 1] : data
  );
  const status = await getScaleStatus();
  if (isPostsScale(status)) {
    try {
      const res = await axios.post(`/api/scale/posts/${postId}/comments`, { content, parentId });
      return extractComment(res.data);
    } catch {
      /* fall through */
    }
  }
  const res = await axios.post(`/api/posts/${postId}/comment`, { content, parentId });
  return extractComment(res.data);
}

/** Upload large files directly to Supabase to avoid serverless request-body limits. */
export async function uploadMediaFile(file: File): Promise<string | null> {
  const status = await getScaleStatus();
  const maxApiUploadBytes = 4 * 1024 * 1024;
  if (status?.supabaseConfigured) {
    let bytesUploadedDirectly = false;
    try {
      const sign = await axios.post('/api/media/sign', {
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
      });
      const { uploadUrl, publicUrl } = sign.data || {};
      if (!uploadUrl || !publicUrl) throw new Error('Storage did not return a signed upload URL.');

      const put = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'x-upsert': 'false',
        },
        body: file,
      });
      if (!put.ok) throw new Error(`Cloud storage rejected the upload (HTTP ${put.status}).`);
      bytesUploadedDirectly = true;

      if (sign.data?.requiresCompletion) {
        await axios.post('/api/media/complete', {
          mediaId: sign.data.mediaId,
          objectKey: sign.data.objectKey,
          contentType: file.type || 'application/octet-stream',
        });
      }
      return publicUrl as string;
    } catch (err) {
      console.warn('[scaleClient] direct storage upload failed', err);
      const responseError = (err as any)?.response?.data?.error;
      const errorMessage =
        typeof responseError === 'string'
          ? responseError
          : typeof responseError?.message === 'string'
            ? responseError.message
            : err instanceof Error
              ? err.message
              : 'Cloud storage upload failed.';
      if (bytesUploadedDirectly || file.size > maxApiUploadBytes) {
        throw new Error(`Direct cloud upload failed: ${errorMessage}`);
      }
    }
  }

  if (file.size > maxApiUploadBytes) {
    throw new Error('Video ka weyn 4 MB wuxuu u baahan yahay Supabase direct storage upload. Hubi SUPABASE_URL iyo bucket-ka.');
  }

  const formData = new FormData();
  formData.append('file', file);
  const res = await axios.post('/api/files/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 600000, // 10 min for large videos
    maxContentLength: Infinity as any,
    maxBodyLength: Infinity as any,
  });
  return (
    res.data?.public_url ||
    res.data?.url ||
    res.data?.file?.public_url ||
    res.data?.file?.url ||
    null
  );
}

export async function fetchChatRooms(): Promise<{ rooms: any[]; usedScale: boolean }> {
  const status = await getScaleStatus();
  if (isMessagesScale(status)) {
    try {
      const res = await axios.get('/api/scale/chat/rooms');
      return { rooms: res.data?.rooms || [], usedScale: true };
    } catch {
      /* fall through */
    }
  }
  const res = await axios.get('/api/chat/rooms');
  const rooms = Array.isArray(res.data) ? res.data : res.data?.rooms || [];
  return { rooms, usedScale: false };
}

export async function fetchChatMessages(
  roomId: string,
  opts?: { before?: string }
): Promise<{ messages: any[]; usedScale: boolean }> {
  const status = await getScaleStatus();
  if (isMessagesScale(status)) {
    try {
      const res = await axios.get(`/api/scale/chat/${encodeURIComponent(roomId)}/messages`, {
        params: { before: opts?.before },
      });
      return { messages: res.data?.messages || [], usedScale: true };
    } catch {
      /* fall through */
    }
  }
  const res = await axios.get('/api/chat/messages', { params: { roomId, before: opts?.before } });
  const messages = Array.isArray(res.data) ? res.data : res.data?.messages || [];
  return { messages, usedScale: false };
}

export async function sendChatMessage(
  roomId: string,
  body: { id?: string; body?: string; text?: string; content?: string; mediaUrl?: string; mediaType?: string }
): Promise<{ message: any; usedScale: boolean }> {
  const status = await getScaleStatus();
  if (isMessagesScale(status)) {
    const res = await axios.post(`/api/scale/chat/${encodeURIComponent(roomId)}/messages`, {
      id: body.id,
      body: body.body || body.text || body.content || '',
      mediaUrl: body.mediaUrl,
      mediaType: body.mediaType,
    });
    return { message: res.data?.message || res.data, usedScale: true };
  }
  const content = body.body || body.text || body.content || '';
  const res = await axios.post('/api/chat/messages', {
    message: {
      id: body.id,
      roomId,
      content,
      type: body.mediaType || (body.mediaUrl ? 'image' : 'text'),
      mediaUrl: body.mediaUrl,
    },
  });
  return { message: res.data?.message || res.data, usedScale: false };
}

export async function deleteChatMessage(roomId: string, messageId: string): Promise<void> {
  const status = await getScaleStatus();
  if (isMessagesScale(status)) {
    await axios.delete(
      `/api/scale/chat/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`
    );
    return;
  }
  await axios.delete(`/api/chat/messages/${encodeURIComponent(messageId)}`);
}

export async function ensureDmRoom(peerId: string): Promise<string | null> {
  const status = await getScaleStatus();
  if (isMessagesScale(status)) {
    try {
      const res = await axios.post('/api/scale/chat/dm', { peerId });
      return res.data?.roomId || null;
    } catch {
      /* fall through */
    }
  }
  return null;
}

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await axios.get('/api/webrtc/ice-servers', { timeout: 8000 });
    const list = res.data?.iceServers;
    const turnConfigured = typeof res.data?.turnConfigured === 'boolean'
      ? res.data.turnConfigured
      : Array.isArray(list) && list.some((server: any) => {
          const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
          return urls.some((url: unknown) => typeof url === 'string' && /^(turn|turns):/i.test(url));
        });
    (window as Window & { __SOMLUUL_TURN_CONFIGURED__?: boolean }).__SOMLUUL_TURN_CONFIGURED__ = turnConfigured;
    if (!turnConfigured) {
      console.warn(res.data?.warning || 'TURN relay is not configured; calls may fail on restrictive networks.');
    }
    if (Array.isArray(list) && list.length) return list as RTCIceServer[];
  } catch (error) {
    console.warn('ICE server configuration could not be loaded; using public STUN servers only.', error);
    (window as Window & { __SOMLUUL_TURN_CONFIGURED__?: boolean }).__SOMLUUL_TURN_CONFIGURED__ = false;
  }
  return [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
}

export async function sendWebrtcSignal(payload: Record<string, unknown>): Promise<void> {
  const status = await getScaleStatus();
  if (isWebrtcScale(status)) {
    await axios.post('/api/scale/webrtc/signal', payload);
    return;
  }
  await axios.post('/api/webrtc/signal', payload);
}

export async function pollWebrtcSignals(params?: {
  roomId?: string;
  after?: string;
  since?: number;
}): Promise<any[]> {
  const status = await getScaleStatus();
  if (isWebrtcScale(status)) {
    const after = params?.after || (
      params?.since ? new Date(params.since).toISOString() : undefined
    );
    const res = await axios.get('/api/scale/webrtc/poll', {
      params: { after, roomId: params?.roomId },
    });
    const signals = Array.isArray(res.data?.signals) ? res.data.signals : [];
    return signals.map((signal: any) => ({
      ...signal,
      roomId: signal.roomId || signal.room_id,
      fromUserId: signal.fromUserId || signal.from_user_id,
      targetUserId: signal.targetUserId || signal.target_user_id,
      fromName: signal.fromName || signal.from_name,
      callType: signal.callType || signal.call_type,
    }));
  }
  const res = await axios.get('/api/webrtc/signal', {
    params: { roomId: params?.roomId, since: params?.since },
  });
  return res.data?.signals || [];
}

/** Warm status cache early (call from App mount). */
export function prefetchScaleStatus(): void {
  void getScaleStatus();
}
