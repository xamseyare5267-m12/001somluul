import React, { useState, useEffect, useRef, useMemo } from 'react';
import axios from 'axios'
import {
  fetchFeedPosts,
  fetchSavedPostIds,
  setPostSaved,
  setProfileFollowing,
  createFeedPost,
  reactToPost,
  commentOnPost,
  uploadMediaFile,
  prefetchScaleStatus
} from '../lib/scaleClient';
import { useLanguage } from './LanguageContext';
import { assertCleanContent, assertCleanFile } from '../lib/contentSafety';
import { 
  ArrowLeft, ChevronLeft, ChevronRight, Heart, ThumbsUp, MessageCircle, Share2, Send, MoreHorizontal, Plus, Video, Image, Music,
  Globe, Bookmark, Sparkles, Check, X, HardDrive, Download, FileText, Megaphone,
  MessageSquare, Minimize2, Maximize2, ShieldCheck, Users, Smile, HeartHandshake, Eye,
  RefreshCw, Play, Trash2
} from 'lucide-react';
import { Post, Story } from '../types';
import { formatTimeAgo } from '../utils';
import { motion, AnimatePresence } from 'motion/react';
import { VideoPlayer } from './VideoPlayer';

interface FeedSectionProps {
  user?: any;
  authToken?: string;
  onGoToStorage?: () => void;
  onDownloadFile?: (file: any) => void;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
  onViewProfile?: (userIdOrHandle: string) => void;
  commentsPostId?: string | null;
  onOpenComments?: (postId: string) => void;
  onCloseComments?: () => void;
}

interface ActiveChatBox {
  id: string;
  name: string;
  avatar: string;
  messages: { id: string; text: string; isSelf: boolean; time: string }[];
  isMinimized: boolean;
}

interface FeedVideoItem {
  postId: string;
  mediaIndex: number;
  url: string;
  title: string;
}

const isVideoSource = (url?: string, mediaType?: string) =>
  mediaType === 'video' || Boolean(url && (
    url.startsWith('data:video') ||
    /\.(mp4|webm|mov|mkv|avi)(?:[?#]|$)/i.test(url)
  ));

const getDisplayHandle = (handle?: string | null) => {
  const cleanHandle = String(handle || '').trim().replace(/^@+/, '');
  if (!cleanHandle || /^(owner|admin|member|somluul)$/i.test(cleanHandle) || /owner[\s_-]*secure/i.test(cleanHandle)) {
    return '';
  }
  return cleanHandle;
};

export const FeedSection: React.FC<FeedSectionProps> = ({
  user,
  authToken,
  onGoToStorage,
  onDownloadFile,
  onShowToast,
  onViewProfile,
  commentsPostId,
  onOpenComments,
  onCloseComments
}) => {
  const { t, language } = useLanguage();

  const renderAuthorAvatar = (avatar: string | null | undefined, name: string, sizeClass: string = "w-10 h-10") => {
    let cleanAvatar = avatar;
    if (cleanAvatar && cleanAvatar.includes('photo-1535713875002-d1d0cf377fde')) {
      cleanAvatar = null;
    }
    const isUrl = cleanAvatar && (cleanAvatar.startsWith('http') || cleanAvatar.startsWith('/') || cleanAvatar.startsWith('data:image'));
    if (isUrl) {
      return (
        <img
          src={cleanAvatar}
          alt={name}
          className={`${sizeClass} rounded-full object-cover border border-gray-100 dark:border-gray-800 shrink-0`}
          referrerPolicy="no-referrer"
        />
      );
    }
    
    // Resolve clean display name if generic placeholders were passed
    let effectiveName = name;
    if (!effectiveName || effectiveName.toLowerCase().includes('avatar') || effectiveName === 'My avatar' || effectiveName === 'User Avatar') {
      effectiveName = user?.first_name ? `${user.first_name} ${user.last_name || ''}`.trim() : (user?.username || 'User');
    }

    const parts = effectiveName.trim().split(' ').filter(Boolean);
    let initials = '👤';
    if (parts.length >= 2) {
      initials = `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    } else if (parts.length === 1 && parts[0].length > 0) {
      initials = parts[0].slice(0, 2).toUpperCase();
    }

    return (
      <div className={`${sizeClass} rounded-full bg-gradient-to-tr from-indigo-600 to-indigo-600 text-white flex items-center justify-center text-xs font-black shadow-xs shrink-0 border border-blue-400/30 font-sans tracking-tight`}>
        {initials}
      </div>
    );
  };

  // State Management
  const [posts, setPosts] = useState<Post[]>([]);
  const savedPostIdsRef = useRef<Set<string>>(new Set());
  const [savingPostIds, setSavingPostIds] = useState<Set<string>>(new Set());
  const [pendingFollowIds, setPendingFollowIds] = useState<Set<string>>(new Set());
  const [feedPage, setFeedPage] = useState(1);
  const [feedHasMore, setFeedHasMore] = useState(true);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [stories, setStories] = useState<Story[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [userFiles, setUserFiles] = useState<any[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [systemNotice, setSystemNotice] = useState('');
  const [isDeletingSystemNotice, setIsDeletingSystemNotice] = useState(false);

  // Active floating chat boxes (Facebook-style)
  const [activeChats, setActiveChats] = useState<ActiveChatBox[]>([]);
  const [chatInputs, setChatInputs] = useState<Record<string, string>>({});

  // Story modals & uploader state
  const [activeStoryGroup, setActiveStoryGroup] = useState<StoryGroup | null>(null);
  const [activeStoryIndex, setActiveStoryIndex] = useState<number>(0);
  const [storyTimer, setStoryTimer] = useState(0);
  const [storyViewers, setStoryViewers] = useState<any[]>([]);
  const [showStoryViewers, setShowStoryViewers] = useState(false);
  const [showStoryCreator, setShowStoryCreator] = useState(false);
  const [newStoryMedia, setNewStoryMedia] = useState('');
  const [newStoryMediaType, setNewStoryMediaType] = useState<'image' | 'video'>('image');
  const [customStoryUrl, setCustomStoryUrl] = useState('');
  const [isCreatingStory, setIsCreatingStory] = useState(false);
  const [deletingStoryId, setDeletingStoryId] = useState<string | null>(null);

  // New Post States
  const [previewMediaModal, setPreviewMediaModal] = useState<{ url: string; type?: string; title?: string; videoIndex?: number } | null>(null);
  const [newPostContent, setNewPostContent] = useState('');
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [postType, setPostType] = useState<'text' | 'image' | 'audio' | 'video'>('text');
  const [imageLink, setImageLink] = useState('');
  const [attachedMediaList, setAttachedMediaList] = useState<{ type: 'image' | 'video' | 'audio'; mediaType?: 'image' | 'video' | 'audio'; url: string }[]>([]);
  const [isPublishingPost, setIsPublishingPost] = useState(false);
  const [openPostMenuId, setOpenPostMenuId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: 'post' | 'user'; id: string } | null>(null);
  const [reportReason, setReportReason] = useState('spam');
  const [hiddenPostIds, setHiddenPostIds] = useState<string[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const feedVideoItems = useMemo<FeedVideoItem[]>(() => posts.flatMap(post => {
    if (post.mediaList?.length) {
      return post.mediaList.flatMap((item, mediaIndex) =>
        isVideoSource(item.url, item.mediaType || item.type)
          ? [{ postId: post.id, mediaIndex, url: item.url, title: post.content }]
          : []
      );
    }
    return isVideoSource(post.mediaUrl, post.mediaType) && post.mediaUrl
      ? [{ postId: post.id, mediaIndex: -1, url: post.mediaUrl, title: post.content }]
      : [];
  }), [posts]);

  const openFeedVideo = (post: Post, url: string, mediaIndex: number) => {
    const videoIndex = feedVideoItems.findIndex(video =>
      video.postId === post.id && video.mediaIndex === mediaIndex
    );
    setPreviewMediaModal({ url, type: 'video', title: post.content, videoIndex });
  };

  const navigateFeedVideo = (direction: -1 | 1) => {
    setPreviewMediaModal(current => {
      if (current?.type !== 'video' || feedVideoItems.length < 2) return current;
      const currentIndex = current.videoIndex ?? feedVideoItems.findIndex(video => video.url === current.url);
      const nextIndex = currentIndex + direction;
      if (nextIndex < 0 || nextIndex >= feedVideoItems.length) return current;
      const nextVideo = feedVideoItems[nextIndex];
      return { ...nextVideo, type: 'video', videoIndex: nextIndex };
    });
  };

  // Comment & Share States
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [replyToComment, setReplyToComment] = useState<Record<string, string | null>>({});
  const [sharingPost, setSharingPost] = useState<Post | null>(null);

  // Refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const storyFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const commentInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Active online contacts — real users only (fetched from API)
  const [onlineContacts, setOnlineContacts] = useState<{ id: string; name: string; avatar: string | null; bio?: string }[]>([]);

  useEffect(() => {
    if (!authToken) return;
    axios.get('/api/profiles', { headers: { Authorization: `Bearer ${authToken}` } })
      .then(res => {
        const profiles = (res.data || [])
          .filter((p: any) => p.id !== user?.id)
          .slice(0, 8)
          .map((p: any) => ({
            id: p.id,
            name: `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.email?.split('@')[0] || 'User',
            avatar: p.avatar || null,
            bio: p.bio || p.work || ''
          }));
        setOnlineContacts(profiles);
      })
      .catch(() => setOnlineContacts([]));
  }, [authToken, user?.id]);

  const [feedAds, setFeedAds] = useState<any[]>([]);
  useEffect(() => {
    axios.get('/api/ads').then(res => setFeedAds(res.data || [])).catch(() => setFeedAds([]));
  }, []);

  // Load Data — supports paginated { data, hasMore } and legacy array responses
  const normalizePostsResponse = (data: any): { list: Post[]; hasMore: boolean; page: number } => {
    if (Array.isArray(data)) return { list: data, hasMore: false, page: 1 };
    if (data && Array.isArray(data.data)) {
      return { list: data.data, hasMore: !!data.hasMore, page: data.page || 1 };
    }
    if (data && Array.isArray(data.posts)) {
      return { list: data.posts, hasMore: !!data.hasMore, page: data.page || 1 };
    }
    return { list: [], hasMore: false, page: 1 };
  };

  const fetchPosts = async (page = 1, append = false) => {
    try {
      if (append) setFeedLoadingMore(true);
      else {
        setFeedLoadingMore(false);
        setIsLoading(true);
        setFeedError(null);
      }
      const savedStatePromise = async () => {
        if (append || !authToken) return { postIds: null, error: null as unknown };
        try {
          return { postIds: await fetchSavedPostIds(), error: null as unknown };
        } catch (error) {
          return { postIds: null, error };
        }
      };
      const [feedResult, savedState] = await Promise.all([
        fetchFeedPosts({ page, limit: 30 }),
        savedStatePromise(),
      ]);
      if (!append) {
        savedPostIdsRef.current = new Set(savedState.postIds || []);
        if (savedState.error) {
          console.error('Error loading saved posts:', savedState.error);
          onShowToast?.(
            language === 'so' ? 'Qoraallada la kaydiyay lama soo heli karin.' : 'Could not load saved posts.',
            'error'
          );
        }
      }
      const serverPosts = feedResult.list.map((post: Post) => ({
        ...post,
        isSaved: savedPostIdsRef.current.has(post.id),
      }));
      const hasMore = feedResult.hasMore;

      const mergedPosts = [...serverPosts];

      const myHandle = (user?.username || user?.email?.split('@')[0] || '').toLowerCase();
      mergedPosts.forEach((p: Post) => {
        if (p.author) {
          if (p.author.avatar && p.author.avatar.includes('photo-1535713875002-d1d0cf377fde')) {
            p.author.avatar = null;
          }
          if (p.author.handle && p.author.handle.toLowerCase() === myHandle) {
            p.author.avatar = user?.avatar || null;
          }
        }
      });

      setPosts(prev => {
        if (!append) return mergedPosts;
        const ids = new Set(prev.map(x => x.id));
        return [...prev, ...mergedPosts.filter(x => !ids.has(x.id))];
      });
      setFeedPage(page);
      setFeedHasMore(hasMore);
      setFeedError(null);
    } catch (err) {
      console.error('Error fetching posts:', err);
      if (!append) {
        setFeedError(
          language === 'so'
            ? 'Posts-ka lama soo rarayn. Hubi internet-ka oo isku day mar kale.'
            : 'Could not load posts. Check your connection and try again.'
        );
      }
    } finally {
      setIsLoading(false);
      setFeedLoadingMore(false);
    }
  };

  const fetchStories = async () => {
    try {
      const response = await axios.get<Story[]>('/api/stories');
      const serverStories = Array.isArray(response.data)
        ? response.data.filter(story => story && story.id && story.mediaUrl)
        : [];
      setStories(serverStories);
    } catch (err) {
      console.error('Error fetching stories:', err);
    }
  };

  interface StoryGroup {
    authorId?: string;
    authorName: string;
    authorAvatar: string | null;
    items: Story[];
    hasUnread: boolean;
  }

  // Group stories by author so each user has ONE story card/entry
  const groupedStories = useMemo<StoryGroup[]>(() => {
    const map: { [key: string]: StoryGroup } = {};
    const chronologicalStories = [...stories].sort((a, b) =>
      new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()
    );
    chronologicalStories.forEach(s => {
      const authorName = (s.authorName || 'SomLuul User').trim();
      const authorId = s.authorId || s.userId;
      const key = authorId || authorName.toLowerCase();
      if (!map[key]) {
        map[key] = {
          authorId,
          authorName,
          authorAvatar: s.authorAvatar || null,
          items: [],
          hasUnread: false
        };
      }
      map[key].items.push(s);
      if (s.isUnread) {
        map[key].hasUnread = true;
      }
    });
    return Object.values(map);
  }, [stories]);

  const fetchSystemNotice = async () => {
    try {
      const response = await axios.get('/api/system-notice');
      setSystemNotice(response.data.system_notice || '');
    } catch (err) {
      console.error('Error fetching system notice:', err);
    }
  };

  const handleDeleteSystemNotice = async () => {
    if (!authToken || user?.role !== 'admin') return;
    if (!window.confirm(t('confirm_delete_announcement'))) return;

    setIsDeletingSystemNotice(true);
    try {
      await axios.post('/api/admin/system-notice', { notice: '' }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setSystemNotice('');
      onShowToast?.(t('announcement_deleted'), 'success');
    } catch (err) {
      console.error('Error deleting system notice:', err);
      onShowToast?.(t('announcement_delete_failed'), 'error');
    } finally {
      setIsDeletingSystemNotice(false);
    }
  };

  const openComments = (postId: string) => onOpenComments?.(postId);

  const handleRefreshFeed = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([fetchPosts(1, false), fetchStories(), fetchSystemNotice()]);
      if (onShowToast) {
        onShowToast(
          language === 'so'
            ? 'Bogga waa la cusbooneysiiyay si guul leh!'
            : 'Page refreshed successfully!',
          'success'
        );
      }
    } catch (err) {
      console.error('Error refreshing feed:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchPosts();
    fetchStories();
    fetchSystemNotice();
    const refreshStories = () => {
      if (document.visibilityState === 'visible') void fetchStories();
    };
    const storyRefreshTimer = window.setInterval(refreshStories, 15000);
    window.addEventListener('somluul:stories-changed', refreshStories);

    if (authToken) {
      setLoadingFiles(true);
      axios.get('/api/files', {
        headers: { Authorization: `Bearer ${authToken}` },
        params: { limit: 5 }
      })
      .then(res => {
        setUserFiles(res.data.data || []);
      })
      .catch(err => {
        console.error("Error loading files in feed:", err);
      })
      .finally(() => {
        setLoadingFiles(false);
      });
    }
    return () => {
      window.clearInterval(storyRefreshTimer);
      window.removeEventListener('somluul:stories-changed', refreshStories);
    };
  }, [authToken]);

  // Handle active story viewer progress bar
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (activeStoryGroup) {
      setStoryTimer(0);
      interval = setInterval(() => {
        setStoryTimer(prev => {
          if (prev >= 100) {
            if (activeStoryIndex < activeStoryGroup.items.length - 1) {
              setActiveStoryIndex(i => i + 1);
              return 0;
            } else {
              setActiveStoryGroup(null);
              return 0;
            }
          }
          return prev + 2;
        });
      }, 100);
    }
    return () => clearInterval(interval);
  }, [activeStoryGroup, activeStoryIndex]);

  // Record story view for analytics / owner viewer list
  useEffect(() => {
    if (!activeStoryGroup || !authToken) return;
    const item: any = activeStoryGroup.items?.[activeStoryIndex];
    if (!item?.id) return;
    setShowStoryViewers(false);
    setStoryViewers([]);
    axios.post(`/api/stories/${item.id}/view`, {}, {
      headers: { Authorization: `Bearer ${authToken}` }
    }).catch(() => {});
    // If this is my story, load viewer list
    const myName = user ? `${user.first_name} ${user.last_name}`.trim().toLowerCase() : '';
    const isMine = (item.authorId && user?.id && item.authorId === user.id) ||
      (activeStoryGroup.authorName || '').trim().toLowerCase() === myName;
    if (isMine) {
      axios.get(`/api/stories/${item.id}/viewers`, {
        headers: { Authorization: `Bearer ${authToken}` }
      }).then(res => {
        setStoryViewers(res.data?.viewers || []);
      }).catch(() => setStoryViewers([]));
    }
  }, [activeStoryGroup, activeStoryIndex, authToken, user?.id]);

  // Server File Upload Helper for Posts & Media
  const uploadFileToServer = async (file: File): Promise<{ type: 'image' | 'video' | 'audio'; url: string }> => {
    const isVideo = file.type.startsWith('video') || file.name.endsWith('.mp4') || file.name.endsWith('.webm') || file.name.endsWith('.mov') || file.name.endsWith('.mkv');
    const mediaType: 'image' | 'video' | 'audio' = isVideo ? 'video' : 'image';

    let token = authToken;
    if (!token) {
      try {
        const saved = localStorage.getItem('auth_session') || sessionStorage.getItem('auth_session');
        if (saved) token = JSON.parse(saved).token;
      } catch (_) {}
    }

    if (!token) throw new Error('Fadlan soo gal si aad media u upload-gareyso.');
    const url = await uploadMediaFile(file);
    if (url && typeof url === 'string' && /^https?:\/\//i.test(url)) {
      return { type: mediaType, url };
    }
    throw new Error('Cloud media upload failed. Check storage and try again.');
  };

  // Image Upload handler
  const triggerImageUpload = () => {
    if (fileInputRef.current) fileInputRef.current.click();
  };

  // Facebook-style limits
  const FB_MAX_IMAGE_BYTES = 10 * 1024 * 1024;   // 10 MB per photo
  const FB_MAX_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB per video
  const FB_MAX_MEDIA_COUNT = 10;
  const FB_MAX_TEXT_LENGTH = 63206;

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const fileList = Array.from(files) as File[];
      for (const file of fileList) {
        try {
          if (attachedMediaList.length >= FB_MAX_MEDIA_COUNT) {
            if (onShowToast) onShowToast(language === 'so' ? `Ugu badnaan ${FB_MAX_MEDIA_COUNT} sawir/muqaal post kasta (sida Facebook).` : `Max ${FB_MAX_MEDIA_COUNT} media per post (Facebook-style).`, 'error');
            break;
          }
          const safety = assertCleanFile(file, language);
          if (!safety.ok) {
            if (onShowToast) onShowToast(safety.message, 'error');
            continue;
          }
          const isVideo = file.type.startsWith('video');
          const maxBytes = isVideo ? FB_MAX_VIDEO_BYTES : FB_MAX_IMAGE_BYTES;
          const maxLabel = isVideo ? '1 GB' : '10 MB';
          if (file.size > maxBytes) {
            if (onShowToast) onShowToast(
              language === 'so'
                ? `Faylka waa weyn yahay (max ${maxLabel}, sida Facebook). Dooro mid ka yar.`
                : `File too large (max ${maxLabel}, Facebook-style).`,
              'error'
            );
            continue;
          }
          const uploaded = await uploadFileToServer(file);
          setAttachedMediaList(prev => {
            if (prev.length >= FB_MAX_MEDIA_COUNT) return prev;
            return [...prev, uploaded];
          });
          setPostType(uploaded.type);
          if (onShowToast) onShowToast(language === 'so' ? 'Sawir/muuqaal waa la lifaaqay — hadda Post riix.' : 'Media attached — click Post.', 'success');
        } catch (err: any) {
          console.error('Media attach failed:', err);
          if (onShowToast) onShowToast(err?.response?.data?.error || err?.message || (language === 'so' ? 'Ku lifaaqidda sawirka way fashilantay.' : 'Failed to attach media.'), 'error');
        }
      }
      e.target.value = '';
    }
  };

  // Video Upload handler
  const triggerVideoUpload = () => {
    if (videoInputRef.current) videoInputRef.current.click();
  };

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const fileList = Array.from(files) as File[];
      for (const file of fileList) {
        try {
          if (attachedMediaList.length >= FB_MAX_MEDIA_COUNT) {
            if (onShowToast) onShowToast(language === 'so' ? `Ugu badnaan ${FB_MAX_MEDIA_COUNT} media post kasta.` : `Max ${FB_MAX_MEDIA_COUNT} media per post.`, 'error');
            break;
          }
          const safety = assertCleanFile(file, language);
          if (!safety.ok) {
            if (onShowToast) onShowToast(safety.message, 'error');
            continue;
          }
          if (file.size > FB_MAX_VIDEO_BYTES) {
            if (onShowToast) onShowToast(language === 'so' ? 'Video aad u weyn (max 1 GB, sida Facebook).' : 'Video too large (max 1 GB, Facebook-style).', 'error');
            continue;
          }
          const uploaded = await uploadFileToServer(file);
          setAttachedMediaList(prev => {
            if (prev.length >= FB_MAX_MEDIA_COUNT) return prev;
            return [...prev, uploaded];
          });
          setPostType(uploaded.type);
          if (onShowToast) onShowToast(language === 'so' ? 'Video waa la lifaaqay — hadda Post riix.' : 'Video attached — click Post.', 'success');
        } catch (err: any) {
          console.error('Video attach failed:', err);
          const detail =
            err?.response?.data?.error ||
            err?.message ||
            (language === 'so' ? 'Video lifaaqid way fashilantay. Hubi storage (Supabase bucket) iyo login.' : 'Failed to attach video. Check storage and login.');
          if (onShowToast) onShowToast(String(detail).slice(0, 180), 'error');
        }
      }
      e.target.value = '';
    }
  };

  // Story file uploader
  const triggerStoryUpload = () => {
    if (storyFileInputRef.current) storyFileInputRef.current.click();
  };

  const handleStoryFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const safety = assertCleanFile(file, language);
      if (!safety.ok) {
        if (onShowToast) onShowToast(safety.message, 'error');
        e.target.value = '';
        return;
      }
      const isVideo = file.type.startsWith('video') || file.name.endsWith('.mp4') || file.name.endsWith('.webm') || file.name.endsWith('.mov');
      const maxBytes = isVideo ? FB_MAX_VIDEO_BYTES : FB_MAX_IMAGE_BYTES;
      const maxLabel = isVideo ? '1 GB' : '10 MB';
      if (file.size > maxBytes) {
        if (onShowToast) onShowToast(
          language === 'so' ? `Story fayl waa weyn yahay (max ${maxLabel}).` : `Story file too large (max ${maxLabel}).`,
          'error'
        );
        e.target.value = '';
        return;
      }
      setNewStoryMediaType(isVideo ? 'video' : 'image');
      // Always prefer durable server/storage upload (base64 breaks large videos)
      uploadFileToServer(file).then((uploaded) => {
        setNewStoryMedia(uploaded.url);
        if (onShowToast) onShowToast(language === 'so' ? 'Story media waa diyaar' : 'Story media ready', 'success');
      }).catch((err: any) => {
        if (isVideo || file.size > 2 * 1024 * 1024) {
          const detail = err?.response?.data?.error || err?.message || (language === 'so' ? 'Upload way fashilantay' : 'Upload failed');
          if (onShowToast) onShowToast(String(detail).slice(0, 160), 'error');
          setNewStoryMedia('');
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => setNewStoryMedia(reader.result as string);
        reader.readAsDataURL(file);
      });
    }
  };

  // Create Post
  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPostContent.trim() && !imageLink && attachedMediaList.length === 0) return;
    if (newPostContent.length > FB_MAX_TEXT_LENGTH) {
      if (onShowToast) onShowToast(
        language === 'so'
          ? `Qoraalka wuu dheer yahay (max ${FB_MAX_TEXT_LENGTH} xaraf, sida Facebook).`
          : `Text too long (max ${FB_MAX_TEXT_LENGTH} chars, Facebook-style).`,
        'error'
      );
      return;
    }
    {
      // Only scan human-written caption — media URLs/data are never keyword-scanned (false positives)
      const safety = assertCleanContent(language, newPostContent);
      if (!safety.ok) {
        if (onShowToast) onShowToast(safety.message, 'error');
        return;
      }
    }

    setIsPublishingPost(true);
    
    // Determine backward-compatible singular mediaUrl and mediaType
    let primaryMediaType = postType;
    let primaryMediaUrl = (postType !== 'text') ? imageLink : undefined;
    
    if (attachedMediaList.length > 0) {
      primaryMediaType = attachedMediaList[0].type;
      primaryMediaUrl = attachedMediaList[0].url;
    }

    const payload = {
      content: newPostContent,
      mediaType: primaryMediaType,
      mediaUrl: primaryMediaUrl,
      mediaList: attachedMediaList.length > 0 ? attachedMediaList : undefined
    };
    const optimisticPostId = `pending-${crypto.randomUUID()}`;
    const optimisticPost: Post = {
      id: optimisticPostId,
      authorId: user?.id,
      author: {
        id: user?.id,
        name: `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || 'You',
        avatar: user?.avatar || '',
        handle: user?.username || user?.email?.split('@')[0] || '',
        verified: user?.role === 'admin',
      },
      content: newPostContent,
      mediaType: primaryMediaType,
      mediaUrl: primaryMediaUrl,
      mediaList: attachedMediaList,
      likes: 0,
      comments: [],
      shares: 0,
      created_at: new Date().toISOString(),
    };
    setPosts(prev => [optimisticPost, ...prev]);

    // Determine token
    let activeToken = authToken;
    if (!activeToken) {
      try {
        const saved = localStorage.getItem('auth_session') || sessionStorage.getItem('auth_session');
        if (saved) {
          const parsed = JSON.parse(saved);
          activeToken = parsed.token;
        }
      } catch (_) {}
    }

    try {
      const { post: newCreatedPost } = await createFeedPost(payload);

      setPosts(prev => [
        newCreatedPost,
        ...prev.filter(post => post.id !== optimisticPostId && post.id !== newCreatedPost.id),
      ]);
      setNewPostContent('');
      setImageLink('');
      setAttachedMediaList([]);
      setPostType('text');
      setComposerExpanded(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (videoInputRef.current) videoInputRef.current.value = '';
      if (onShowToast) onShowToast('Farriintaada/Muuqaalkaaga waa la daabacay!', 'success');
    } catch (err: any) {
      setPosts(prev => prev.filter(post => post.id !== optimisticPostId));
      console.error('Error creating post on server:', err);
      if (onShowToast) {
        onShowToast(
          err?.response?.data?.error || err?.message || (language === 'so' ? 'Post-ka lama daabicin. Server-ka hubi oo isku day mar kale.' : 'Post was not published. Check the server and try again.'),
          'error'
        );
      }
    } finally {
      setIsPublishingPost(false);
    }
  };

  // Create Story
  const handlePublishStory = async () => {
    const media = newStoryMedia || customStoryUrl;
    if (!media) {
      if (onShowToast) onShowToast('Fadlan geli sawir ama muuqaal!', 'error');
      return;
    }

    let isVideo = newStoryMediaType === 'video';
    if (media.startsWith('data:video') || media.includes('.mp4') || media.includes('.webm') || media.includes('.mov')) {
      isVideo = true;
    }

    setIsCreatingStory(true);
    try {
      const response = await axios.post('/api/stories', {
        mediaUrl: media,
        mediaType: isVideo ? 'video' : 'image'
      }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });

      const newStoryItem = response.data;

      setStories(previous => [newStoryItem, ...previous.filter(story => story.id !== newStoryItem.id)]);
      window.dispatchEvent(new Event('somluul:stories-changed'));
      setShowStoryCreator(false);
      setNewStoryMedia('');
      setCustomStoryUrl('');
      setNewStoryMediaType('image');
      if (onShowToast) onShowToast('Sheekadaada (Story/Status) waa la daray!', 'success');
    } catch (err) {
      console.error('Error publishing story:', err);
      if (onShowToast) onShowToast('Ku darista sheekada waa ay guuldareysatay.', 'error');
    } finally {
      setIsCreatingStory(false);
    }
  };

  const handleDeleteStory = async (story: Story) => {
    if (!authToken || !user?.id || (story.authorId !== user.id && story.userId !== user.id)) return;
    if (!window.confirm(language === 'so' ? 'Ma hubtaa inaad status-kan tirtirayso?' : 'Are you sure you want to delete this status?')) return;

    setDeletingStoryId(story.id);
    try {
      await axios.delete(`/api/stories/${encodeURIComponent(story.id)}`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setStories(previous => previous.filter(item => item.id !== story.id));
      window.dispatchEvent(new Event('somluul:stories-changed'));
      setShowStoryViewers(false);

      if (activeStoryGroup) {
        const remainingItems = activeStoryGroup.items.filter(item => item.id !== story.id);
        if (remainingItems.length === 0) {
          setActiveStoryGroup(null);
        } else {
          setActiveStoryGroup({ ...activeStoryGroup, items: remainingItems });
          setActiveStoryIndex(index => Math.min(index, remainingItems.length - 1));
        }
      }

      onShowToast?.(language === 'so' ? 'Status-ka waa la tirtiray.' : 'Status deleted.', 'success');
    } catch (err: any) {
      onShowToast?.(err?.response?.data?.error || (language === 'so' ? 'Status-ka lama tirtiri karin.' : 'Could not delete status.'), 'error');
    } finally {
      setDeletingStoryId(null);
    }
  };


  // Infinite scroll: load next page near bottom of window
  useEffect(() => {
    const onScroll = () => {
      if (!feedHasMore || feedLoadingMore || isLoading) return;
      const nearBottom = window.innerHeight + window.scrollY >= document.body.offsetHeight - 400;
      if (nearBottom) {
        fetchPosts(feedPage + 1, true);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [feedHasMore, feedLoadingMore, feedPage, isLoading]);

  // Multi-reaction: like | love | haha | wow | sad | angry
  type ReactionKind = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);

  const REACTION_META: Record<ReactionKind, { emoji: string; label: string; color: string }> = {
    like:  { emoji: '👍', label: 'Like',  color: 'text-blue-600' },
    love:  { emoji: '❤️', label: 'Love',  color: 'text-red-500' },
    haha:  { emoji: '😆', label: 'Haha',  color: 'text-amber-500' },
    wow:   { emoji: '😮', label: 'Wow',   color: 'text-amber-400' },
    sad:   { emoji: '😢', label: 'Sad',   color: 'text-amber-600' },
    angry: { emoji: '😡', label: 'Angry', color: 'text-orange-600' },
  };

  const toggleLike = async (postId: string, type: ReactionKind) => {
    setReactionPickerFor(null);
    const reaction = type || 'like';
    // Optimistic update (array-based reactions matching server shape)
    setPosts(prev => prev.map(p => {
      if (p.id !== postId) return p;
      const prevReaction = ((p as any).myReaction as ReactionKind | null) || null;
      const nextReaction = prevReaction === reaction ? null : reaction;
      const reactions: Record<string, string[]> = {
        like: [], love: [], haha: [], wow: [], sad: [], angry: [],
        ...((p.reactions && typeof p.reactions === 'object') ? Object.fromEntries(
          Object.entries(p.reactions as any).map(([k, v]) => [k, Array.isArray(v) ? [...v] : []])
        ) : {}),
      };
      const uid = user?.id || 'me';
      for (const k of Object.keys(reactions)) {
        reactions[k] = (reactions[k] || []).filter((id: string) => id !== uid);
      }
      if (nextReaction) {
        if (!reactions[nextReaction]) reactions[nextReaction] = [];
        reactions[nextReaction] = [...reactions[nextReaction], uid];
      }
      const total = Object.values(reactions).reduce((s, arr) => s + (arr?.length || 0), 0);
      return {
        ...p,
        reactions,
        myReaction: nextReaction,
        userReaction: nextReaction,
        isLiked: nextReaction === 'like',
        isLoved: nextReaction === 'love',
        likes: total,
        likedBy: reactions.like || [],
        lovedBy: reactions.love || [],
      } as any;
    }));
    try {
      const data = await reactToPost(postId, reaction);
      // If server returned full post, merge authoritative counts
      if (data && data.id === postId) {
        setPosts(prev => prev.map(p => {
          if (p.id !== postId) return p;
          return {
            ...p,
            ...data,
            myReaction: data.myReaction ?? data.userReaction ?? (p as any).myReaction,
            isLiked: data.isLiked ?? data.myReaction === 'like',
            isLoved: data.isLoved ?? data.myReaction === 'love',
            likes: data.likes ?? p.likes,
            reactions: data.reactions || p.reactions,
          } as any;
        }));
      }
    } catch (err) {
      console.error('Error toggling reaction:', err);
      // Revert by reloading is heavy; leave optimistic state — user can refresh
      if (onShowToast) onShowToast(language === 'so' ? 'Like ma shaqeyn. Hubi login-ka.' : 'Like failed. Check you are logged in.', 'error');
    }
  };

  const getPostAuthorId = (post: Post) => post.author.id || post.authorId;

  const isOwnPost = (post: Post) => {
    const authorId = getPostAuthorId(post);
    if (authorId && user?.id) return authorId === user.id;
    const postHandle = String(post.author.handle || '').toLowerCase();
    const myHandles = [
      user?.username,
      user?.email?.split('@')[0],
    ].filter(Boolean).map((handle: string) => handle.toLowerCase());
    return !!postHandle && myHandles.includes(postHandle);
  };

  const isFollowingPostAuthor = (post: Post): boolean | undefined => {
    if (typeof post.author.isFollowing === 'boolean') return post.author.isFollowing;
    const authorId = getPostAuthorId(post);
    if (authorId && Array.isArray(user?.following)) return user.following.includes(authorId);
    return undefined;
  };

  const toggleFollowPostAuthor = async (post: Post) => {
    if (!authToken) {
      onShowToast?.(
        language === 'so' ? 'Gal si aad qof u follow-gareyso.' : 'Sign in to follow people.',
        'error'
      );
      return;
    }

    const requestKey = getPostAuthorId(post) || post.author.handle || post.id;
    if (pendingFollowIds.has(requestKey)) return;
    setPendingFollowIds(previous => new Set(previous).add(requestKey));

    try {
      let authorId = getPostAuthorId(post);
      let currentlyFollowing = isFollowingPostAuthor(post);

      if (!authorId || typeof currentlyFollowing !== 'boolean') {
        const lookupKey = authorId || post.author.handle;
        if (!lookupKey) throw new Error('Post author profile is unavailable.');
        const profileResponse = await axios.get(`/api/profiles/${encodeURIComponent(lookupKey)}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        authorId = profileResponse.data?.id || authorId;
        if (typeof profileResponse.data?.isFollowing === 'boolean') {
          currentlyFollowing = profileResponse.data.isFollowing;
        }
      }

      if (!authorId || typeof currentlyFollowing !== 'boolean') {
        throw new Error('Could not determine the current follow state.');
      }

      const result = await setProfileFollowing(authorId, !currentlyFollowing);
      setPosts(previous => previous.map(item => {
        const itemAuthorId = getPostAuthorId(item);
        const sameAuthor = itemAuthorId
          ? itemAuthorId === authorId
          : item.author.handle === post.author.handle;
        return sameAuthor
          ? { ...item, author: { ...item.author, id: authorId, isFollowing: result.isFollowing } }
          : item;
      }));
      onShowToast?.(
        result.isFollowing
          ? (language === 'so' ? 'Hadda waad la socotaa qofkaan.' : 'You are now following this person.')
          : (language === 'so' ? 'Waad joojisay la socoshada qofkaan.' : 'You unfollowed this person.'),
        'success'
      );
    } catch (error) {
      console.error('Error following post author:', error);
      onShowToast?.(
        language === 'so' ? 'Follow-ku ma shaqeyn. Mar kale isku day.' : 'Follow failed. Please try again.',
        'error'
      );
    } finally {
      setPendingFollowIds(previous => {
        const next = new Set(previous);
        next.delete(requestKey);
        return next;
      });
    }
  };

  const toggleSave = async (postId: string) => {
    if (!authToken) {
      onShowToast?.(
        language === 'so' ? 'Gal si aad qoraal u kaydsato.' : 'Sign in to save posts.',
        'error'
      );
      return;
    }
    if (savingPostIds.has(postId)) return;

    const currentPost = posts.find(post => post.id === postId);
    if (!currentPost) return;
    const wasSaved = !!currentPost.isSaved;
    const nextSaved = !wasSaved;
    setSavingPostIds(previous => new Set(previous).add(postId));
    setPosts(previous => previous.map(post => post.id === postId ? { ...post, isSaved: nextSaved } : post));

    try {
      const saved = await setPostSaved(postId, nextSaved);
      setPosts(previous => previous.map(post => post.id === postId ? { ...post, isSaved: saved } : post));
      const savedPostIds = new Set(savedPostIdsRef.current);
      if (saved) savedPostIds.add(postId);
      else savedPostIds.delete(postId);
      savedPostIdsRef.current = savedPostIds;
      onShowToast?.(
        saved
          ? (language === 'so' ? 'Qoraalka waa la kaydiyay.' : 'Post saved.')
          : (language === 'so' ? 'Qoraalka waa laga saaray kaydinta.' : 'Post removed from saved posts.'),
        'success'
      );
    } catch (error) {
      console.error('Error saving post:', error);
      setPosts(previous => previous.map(post => post.id === postId ? { ...post, isSaved: wasSaved } : post));
      onShowToast?.(
        language === 'so' ? 'Qoraalka lama kaydin karin. Mar kale isku day.' : 'Could not save post. Please try again.',
        'error'
      );
    } finally {
      setSavingPostIds(previous => {
        const next = new Set(previous);
        next.delete(postId);
        return next;
      });
    }
  };

  // Comment Addition (supports nested replies via parentId)
  const handleAddComment = async (postId: string) => {
    const text = commentInputs[postId];
    if (!text || !text.trim()) return;
    const parentId = replyToComment[postId] || undefined;

    try {
      const comment = await commentOnPost(postId, text, parentId);
      setPosts(previous => previous.map(p => {
        if (p.id !== postId) return p;
        const comments = Array.isArray(p.comments) ? [...p.comments, comment] : [comment];
        return { ...p, comments };
      }));
      setCommentInputs(previous => ({ ...previous, [postId]: '' }));
      setReplyToComment(previous => ({ ...previous, [postId]: null }));
    } catch (err) {
      console.error('Error adding comment:', err);
      onShowToast?.(
        language === 'so' ? 'Faallada lama dirin. Fadlan mar kale isku day.' : 'Comment was not sent. Please try again.',
        'error'
      );
    }
  };

  const submitReport = async () => {
    if (!reportTarget || !authToken) return;
    try {
      await axios.post('/api/reports', {
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reason: reportReason,
        details: ''
      }, { headers: { Authorization: `Bearer ${authToken}` } });
      if (onShowToast) onShowToast(language === 'so' ? 'Warbixinta waa la diray. Waad ku mahadsan tahay.' : 'Report submitted. Thank you.', 'success');
      setReportTarget(null);
      setOpenPostMenuId(null);
    } catch (err: any) {
      if (onShowToast) onShowToast(err?.response?.data?.error || 'Report failed', 'error');
    }
  };

  const hidePost = (postId: string) => {
    setHiddenPostIds(prev => [...prev, postId]);
    setOpenPostMenuId(null);
    if (onShowToast) onShowToast(language === 'so' ? 'Post-ka waa la qariyay.' : 'Post hidden.', 'success');
  };

  const deleteOwnPost = async (postId: string) => {
    if (!authToken) return;
    try {
      await axios.delete(`/api/posts/${postId}`, { headers: { Authorization: `Bearer ${authToken}` } });
      setPosts(prev => prev.filter(p => p.id !== postId));
      if (onShowToast) onShowToast(language === 'so' ? 'Post-ka waa la tirtiray.' : 'Post deleted.', 'success');
    } catch (err: any) {
      if (onShowToast) onShowToast(err?.response?.data?.error || 'Delete failed', 'error');
    }
    setOpenPostMenuId(null);
  };

  const togglePinPost = async (postId: string) => {
    if (!authToken) return;
    try {
      const res = await axios.post(`/api/posts/${postId}/pin`, {}, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setPosts(prev => {
        const updated = prev.map(x => x.id === postId ? { ...x, ...res.data } : x);
        updated.sort((a, b) => {
          const ap = (a as any).isPinned ? 1 : 0;
          const bp = (b as any).isPinned ? 1 : 0;
          if (bp !== ap) return bp - ap;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        return updated;
      });
      setOpenPostMenuId(null);
      if (onShowToast) onShowToast(res.data.isPinned ? (language === 'so' ? 'Post waa la pin-gareeyay' : 'Post pinned') : (language === 'so' ? 'Pin waa laga qaaday' : 'Post unpinned'), 'success');
    } catch (err: any) {
      if (onShowToast) onShowToast(err?.response?.data?.error || 'Pin failed', 'error');
    }
  };

  // Share post helper
  const triggerSharePost = (post: Post) => {
    setSharingPost(post);
  };

  const confirmShare = async (option: 'messenger' | 'timeline' | 'copy') => {
    if (!sharingPost) return;

    if (option === 'copy') {
      const postUrl = `${window.location.origin}/?tab=feed&post=${encodeURIComponent(sharingPost.id)}`;
      try {
        await navigator.clipboard.writeText(postUrl);
        if (onShowToast) onShowToast(language === 'so' ? 'Link-ga waa la koobiyeeyay!' : 'Link copied!', 'success');
      } catch {
        if (onShowToast) onShowToast('Copy failed', 'error');
      }
    } else if (option === 'timeline') {
      const content = `🔄 Wadaagay qoraalka ${sharingPost.author?.handle ? '@' + sharingPost.author.handle : (sharingPost.author?.name || '')}:\n\n"${sharingPost.content || ''}"`;
      try {
        if (authToken) {
          const res = await axios.post('/api/posts', {
            content,
            mediaType: sharingPost.mediaType || 'none',
            mediaUrl: sharingPost.mediaUrl || undefined,
            sharedFromPostId: sharingPost.id,
          }, { headers: { Authorization: `Bearer ${authToken}` } });
          const created = res.data?.post || res.data;
          if (created) {
            setPosts(prev => [created, ...prev]);
          }
          if (onShowToast) onShowToast(language === 'so' ? 'Qoraalka waa lagu daray timeline-kaaga!' : 'Shared to your timeline!', 'success');
        } else {
          if (onShowToast) onShowToast(language === 'so' ? 'Fadlan soo gal si aad u wadaagto' : 'Please log in to share', 'error');
        }
      } catch (err: any) {
        if (onShowToast) onShowToast(err?.response?.data?.error || 'Share failed', 'error');
      }
    } else if (option === 'messenger') {
      // Open real messenger with share intent via localStorage target
      try {
        localStorage.setItem('somluul_share_post', JSON.stringify({
          id: sharingPost.id,
          content: sharingPost.content,
          author: sharingPost.author,
        }));
      } catch (_) {}
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '?tab=messenger');
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
      if (onShowToast) onShowToast(language === 'so' ? 'Messenger — dooro qof aad ula wadaagto' : 'Messenger — pick who to share with', 'success');
    }

    setSharingPost(null);
  };

  // Open Chatbox
  const handleOpenChat = (contact: any) => {
    // Check if already open
    if (activeChats.find(c => c.id === contact.id)) {
      setActiveChats(activeChats.map(c => c.id === contact.id ? { ...c, isMinimized: false } : c));
      return;
    }

    // Max 3 chat boxes on screen
    const rawChats = [...activeChats];
    if (rawChats.length >= 3) {
      rawChats.shift(); // remove oldest
    }

    const newChat: ActiveChatBox = {
      id: contact.id,
      name: contact.name,
      avatar: contact.avatar,
      messages: [],
      isMinimized: false
    };

    setActiveChats([...rawChats, newChat]);
  };

  // Close Chatbox
  const handleCloseChat = (chatId: string) => {
    setActiveChats(activeChats.filter(c => c.id !== chatId));
  };

  // Minimize Chatbox
  const toggleMinimizeChat = (chatId: string) => {
    setActiveChats(activeChats.map(c => c.id === chatId ? { ...c, isMinimized: !c.isMinimized } : c));
  };

  // Send Messenger message from floating chatbox
  const handleSendChatMessage = (chatId: string) => {
    const text = chatInputs[chatId];
    if (!text || !text.trim()) return;

    setActiveChats(prev => prev.map(c => {
      if (c.id === chatId) {
        return {
          ...c,
          messages: [
            ...c.messages,
            { id: `m-${Date.now()}`, text, isSelf: true, time: 'Just now' }
          ]
        };
      }
      return c;
    }));

    setChatInputs({ ...chatInputs, [chatId]: '' });
    // Real delivery only — no auto-reply bots. Other user answers themselves via Messenger.
  };

  if (commentsPostId) {
    const commentsPost = posts.find(post => post.id === commentsPostId);

    return (
      <div className="max-w-3xl mx-auto w-full min-h-[65vh] px-3 sm:px-4 pb-36 md:pb-20">
        <header className="sticky top-0 z-20 flex items-center gap-3 bg-[var(--sl-bg)]/95 dark:bg-[var(--sl-bg)]/95 backdrop-blur border-b border-gray-200 dark:border-[var(--sl-border)] py-3">
          <button
            type="button"
            onClick={onCloseComments}
            aria-label={language === 'so' ? 'Ku noqo qoraalka' : 'Back to post'}
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-800"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="font-bold text-lg text-gray-900 dark:text-white">{t('comments_title')}</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {commentsPost
                ? `${commentsPost.comments.length} ${t('comments_title')}`
                : (language === 'so' ? 'Faallooyinka qoraalka' : 'Post comments')}
            </p>
          </div>
        </header>

        {isLoading && !commentsPost ? (
          <div className="space-y-3 py-5" aria-label={language === 'so' ? 'Faallooyinka waa la soo rarayaa' : 'Loading comments'}>
            <div className="h-20 rounded-2xl bg-gray-200 dark:bg-gray-800 animate-pulse" />
            <div className="h-16 rounded-2xl bg-gray-200 dark:bg-gray-800 animate-pulse" />
            <div className="h-16 rounded-2xl bg-gray-200 dark:bg-gray-800 animate-pulse" />
          </div>
        ) : !commentsPost ? (
          <div className="my-6 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-[var(--sl-bg-card)] p-6 text-center">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {language === 'so' ? 'Qoraalkan lama helin ama hadda lama heli karo.' : 'This post could not be found or is no longer available.'}
            </p>
            <button type="button" onClick={onCloseComments} className="mt-4 text-sm font-semibold text-indigo-600 dark:text-indigo-400">
              {language === 'so' ? 'Ku noqo feed-ka' : 'Back to feed'}
            </button>
          </div>
        ) : (
          <>
            <article className="my-4 rounded-2xl border border-gray-200 dark:border-[var(--sl-border)] bg-white dark:bg-[var(--sl-bg-card)] p-4 shadow-sm">
              <div className="flex items-center gap-3">
                {renderAuthorAvatar(commentsPost.author.avatar, commentsPost.author.name, 'w-10 h-10')}
                <div className="min-w-0">
                  <p className="font-bold text-sm text-gray-900 dark:text-white truncate">{commentsPost.author.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{formatTimeAgo(commentsPost.created_at)}</p>
                </div>
              </div>
              {commentsPost.content && (
                <p className="mt-3 text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words">
                  {commentsPost.content}
                </p>
              )}
            </article>

            <section className="rounded-2xl border border-gray-200 dark:border-[var(--sl-border)] bg-white dark:bg-[var(--sl-bg-card)] shadow-sm">
              <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">{t('comments_title')}</h2>
              </div>
              <div className="p-4 space-y-4">
                {commentsPost.comments.length === 0 ? (
                  <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                    {language === 'so' ? 'Weli faallo lama qorin. Noqo qofka ugu horreeya.' : 'No comments yet. Be the first to comment.'}
                  </p>
                ) : (
                  commentsPost.comments.filter(comment => !comment.parentId).map(comment => (
                    <div key={comment.id} className="space-y-3">
                      <div className="flex gap-2.5 items-start">
                        <button type="button" onClick={() => comment.authorId && onViewProfile?.(comment.authorId)} className="shrink-0">
                          {renderAuthorAvatar(comment.authorAvatar, comment.authorName, 'w-9 h-9')}
                        </button>
                        <div className="min-w-0 flex-1 rounded-2xl bg-[var(--sl-bg)] dark:bg-[#3a3b3c] px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => comment.authorId && onViewProfile?.(comment.authorId)}
                              className="font-bold text-sm text-gray-900 dark:text-gray-100 text-left hover:underline"
                            >
                              {comment.authorName}
                            </button>
                            <span className="shrink-0 text-[11px] text-gray-500 dark:text-gray-400">{formatTimeAgo(comment.created_at)}</span>
                          </div>
                          <p className="mt-1 text-sm text-gray-700 dark:text-gray-200 leading-relaxed whitespace-pre-wrap break-words">
                            {comment.content}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyToComment({ ...replyToComment, [commentsPost.id]: comment.id });
                              commentInputRefs.current[commentsPost.id]?.focus();
                            }}
                            className="mt-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {language === 'so' ? 'Jawaab' : 'Reply'}
                          </button>
                        </div>
                      </div>
                      {commentsPost.comments.filter(reply => reply.parentId === comment.id).map(reply => (
                        <div key={reply.id} className="ml-8 sm:ml-12 flex gap-2.5 items-start">
                          <button type="button" onClick={() => reply.authorId && onViewProfile?.(reply.authorId)} className="shrink-0">
                            {renderAuthorAvatar(reply.authorAvatar, reply.authorName, 'w-8 h-8')}
                          </button>
                          <div className="min-w-0 flex-1 rounded-2xl bg-gray-50 dark:bg-[#1a2235] px-3.5 py-2 border border-gray-100 dark:border-gray-800">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => reply.authorId && onViewProfile?.(reply.authorId)}
                                className="font-bold text-sm text-gray-900 dark:text-gray-100 text-left hover:underline"
                              >
                                {reply.authorName}
                              </button>
                              <span className="shrink-0 text-[11px] text-gray-500 dark:text-gray-400">{formatTimeAgo(reply.created_at)}</span>
                            </div>
                            <p className="mt-1 text-sm text-gray-700 dark:text-gray-200 leading-relaxed whitespace-pre-wrap break-words">
                              {reply.content}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </div>
            </section>

            <form
              onSubmit={event => {
                event.preventDefault();
                void handleAddComment(commentsPost.id);
              }}
              className="fixed left-0 right-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 mx-auto mt-3 w-full max-w-3xl bg-[var(--sl-bg)]/95 dark:bg-[var(--sl-bg)]/95 backdrop-blur border-t border-gray-200 dark:border-[var(--sl-border)] px-3 sm:px-4 py-3 md:sticky md:bottom-0 md:px-0"
            >
              {replyToComment[commentsPost.id] && (
                <div className="flex items-center justify-between gap-2 px-1 pb-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  <span>{language === 'so' ? 'Waxaad u jawaabaysaa faallo' : 'Replying to a comment'}</span>
                  <button
                    type="button"
                    onClick={() => setReplyToComment({ ...replyToComment, [commentsPost.id]: null })}
                    className="text-gray-500 dark:text-gray-300"
                  >
                    {language === 'so' ? 'Ka noqo' : 'Cancel'}
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2.5">
                {renderAuthorAvatar(user?.avatar, 'My avatar', 'w-9 h-9')}
                <input
                  type="text"
                  aria-label={t('write_comment')}
                  placeholder={replyToComment[commentsPost.id]
                    ? (language === 'so' ? 'Qor jawaabta…' : 'Write a reply…')
                    : t('write_comment')}
                  className="min-w-0 flex-1 rounded-full bg-white dark:bg-[#3a3b3c] border border-gray-200 dark:border-gray-700 px-4 py-2.5 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={commentInputs[commentsPost.id] || ''}
                  ref={node => { commentInputRefs.current[commentsPost.id] = node; }}
                  onChange={event => setCommentInputs({ ...commentInputs, [commentsPost.id]: event.target.value })}
                />
                <button
                  type="submit"
                  aria-label={language === 'so' ? 'Dir faallada' : 'Send comment'}
                  className="w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0"
                >
                  <Send size={17} />
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    );
  }

  return (
    <div id="feed-root-grid" className="feed-root grid grid-cols-1 xl:grid-cols-[280px_minmax(0,680px)_280px] gap-0 sm:gap-4 max-w-[1080px] mx-auto py-0 sm:py-2 px-0 sm:px-2 md:px-3 pb-20 md:pb-3 w-full bg-[var(--sl-bg)] dark:bg-[var(--sl-bg)] isolate">
      
      {/* 1. LEFT SIDEBAR: Nav and Quick Stats (Visible on desktop XL) */}
      <div className="hidden xl:flex flex-col space-y-6">
        <div className="feed-card bg-white dark:bg-[var(--sl-bg-card)] border border-gray-200 dark:border-[var(--sl-border)] rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-3 pb-4 border-b border-gray-100 dark:border-gray-800/60 mb-4">
            {renderAuthorAvatar(user?.avatar, 'User Avatar', 'w-12 h-12')}
            <div>
              <h4 className="text-sm font-bold text-gray-900 dark:text-white leading-tight">
                {user?.first_name} {user?.last_name}
              </h4>
              <p className="text-[10px] text-gray-500 dark:text-gray-300 font-mono">
                {getDisplayHandle(user?.username || user?.email?.split('@')?.[0])
                  ? `@${getDisplayHandle(user?.username || user?.email?.split('@')?.[0])}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs p-2 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-xl transition-all">
              <span className="text-gray-500 dark:text-gray-400 font-medium flex items-center gap-2">
                <Users size={14} className="text-indigo-500" /> {t('profile_followers_count')}
              </span>
              <span className="font-bold text-gray-800 dark:text-white">{Array.isArray((user as any)?.followers) ? (user as any).followers.length : ((user as any)?.followers_count ?? 0)}</span>
            </div>
            <div className="flex items-center justify-between text-xs p-2 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-xl transition-all">
              <span className="text-gray-500 dark:text-gray-400 font-medium flex items-center gap-2">
                <Smile size={14} className="text-emerald-500" /> {t('profile_following_count')}
              </span>
              <span className="font-bold text-gray-800 dark:text-white">{Array.isArray(user?.following) ? user.following.length : (user?.following_count || 0)}</span>
            </div>
            <div className="flex items-center justify-between text-xs p-2 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-xl transition-all">
              <span className="text-gray-500 dark:text-gray-400 font-medium flex items-center gap-2">
                <Eye size={14} className="text-amber-500" /> {t('profile_views')}
              </span>
              <span className="font-bold text-gray-800 dark:text-white">324 kan toddobaadkan</span>
            </div>
          </div>
        </div>

        {/* Quick Help & Privacy Pledge */}
        <div className="bg-gradient-to-br from-[#121824] to-[#1a2333] border border-gray-800 rounded-2xl p-4 text-white">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck size={16} className="text-indigo-400" />
            <h4 className="text-xs font-bold uppercase tracking-wider">{t('security_title')}</h4>
          </div>
          <p className="text-[11px] text-gray-300 leading-relaxed">
            {t('security_desc')}
          </p>
        </div>
      </div>

      {/* 2. MIDDLE CONTENT COLUMN: Composer → Stories → Posts (Facebook order) */}
      <div className="flex flex-col gap-2 sm:gap-4 min-w-0 w-full">

        {/* SYSTEM NOTICE (If any) */}
        {systemNotice && (
          <div className="order-0 p-4 bg-amber-500/10 dark:bg-amber-950/20 border border-amber-500/20 dark:border-amber-900/30 rounded-2xl flex items-start gap-3.5 shadow-xs relative overflow-hidden animate-fade-in">
            <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-amber-500/20 to-transparent rounded-full blur-2xl pointer-events-none" />
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 dark:bg-amber-500/25 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 border border-amber-500/20">
              <Megaphone size={17} className="animate-bounce" />
            </div>
            <div className="space-y-1 grow min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-700 dark:text-amber-300 flex items-center gap-1">
                  📢 {t('system_notice_title')}
                </span>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={handleDeleteSystemNotice}
                    disabled={isDeletingSystemNotice}
                    aria-label={t('delete_announcement')}
                    className="rounded-lg p-1 text-amber-800 hover:bg-amber-500/10 dark:text-amber-200 disabled:opacity-50"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <p className="text-xs font-semibold text-gray-800 dark:text-gray-200 leading-relaxed whitespace-pre-line">
                {systemNotice}
              </p>
            </div>
          </div>
        )}

        {/* STORIES BAR — Facebook-style story cards */}
        <div id="stories-wrapper" className="order-2 feed-card bg-white dark:bg-[var(--sl-bg-card)] border border-gray-200/80 dark:border-[var(--sl-border)] rounded-xl sm:rounded-2xl p-2 sm:p-3 shadow-sm">
          <div className="flex gap-2 overflow-x-auto pb-0.5 pt-0.5 scrollbar-none snap-x">
            <div
              onClick={() => setShowStoryCreator(true)}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setShowStoryCreator(true);
                }
              }}
              className="relative w-[112px] h-[200px] sm:w-[112px] sm:h-[200px] rounded-[10px] overflow-hidden shrink-0 cursor-pointer shadow-sm border border-gray-200 dark:border-[var(--sl-border)] group flex flex-col bg-white dark:bg-[var(--sl-bg-card)]"
            >
              <div className="h-[70%] w-full overflow-hidden bg-gray-100 dark:bg-gray-800">
                {user?.avatar && (user.avatar.startsWith('http') || user.avatar.startsWith('data:image')) && !user.avatar.includes('photo-1535713875002-d1d0cf377fde') ? (
                  <img
                    src={user.avatar}
                    alt={`${user.first_name || ''} ${user.last_name || ''}`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-all duration-500"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-tr from-slate-800 via-blue-900 to-indigo-900 flex flex-col items-center justify-center text-white p-2 text-center group-hover:scale-105 transition-all duration-500">
                    <div className="w-12 h-12 rounded-full bg-[var(--somluul-primary)]/80 border border-blue-400/40 flex items-center justify-center font-black text-base shadow-inner mb-1">
                      {user?.first_name && user?.last_name ? `${user.first_name[0]}${user.last_name[0]}`.toUpperCase() : (user?.first_name ? user.first_name.slice(0, 2).toUpperCase() : '👤')}
                    </div>
                    <span className="text-[10px] font-bold opacity-90 truncate max-w-full">
                      {user?.first_name ? `${user.first_name} ${user.last_name || ''}` : 'User'}
                    </span>
                  </div>
                )}
              </div>
              <div className="relative h-[30%] bg-white dark:bg-[var(--sl-bg-card)] flex flex-col items-center justify-center pt-2 pb-1 px-1">
                <div className="absolute -top-5 left-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[var(--somluul-primary)] text-white flex items-center justify-center border-4 border-white dark:border-[#242526] shadow-md group-hover:scale-110 transition-all duration-300">
                  <Plus size={18} />
                </div>
                <span className="text-[12px] font-semibold text-[#050505] dark:text-[#e4e6eb] tracking-tight text-center truncate w-full px-1">
                  {t('create_story')}
                </span>
              </div>
            </div>

            {/* Stories mapping (Grouped by User) */}
            {groupedStories.map(group => {
              const latestItem = group.items[group.items.length - 1];
              if (!latestItem) return null;
              const isVideo = latestItem.mediaType === 'video' || (typeof latestItem.mediaUrl === 'string' && (latestItem.mediaUrl.startsWith('data:video') || latestItem.mediaUrl.includes('.mp4') || latestItem.mediaUrl.includes('.webm') || latestItem.mediaUrl.includes('.mov')));
              return (
                <div
                  key={group.authorId || group.authorName}
                  onClick={() => {
                    setActiveStoryGroup(group);
                    setActiveStoryIndex(0);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setActiveStoryGroup(group);
                      setActiveStoryIndex(0);
                    }
                  }}
                  className="relative w-[88px] h-[148px] sm:w-[112px] sm:h-[190px] md:w-[120px] md:h-[200px] rounded-[10px] overflow-hidden shrink-0 cursor-pointer shadow-sm group snap-start"
                >
                  {isVideo ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-black">
                      <VideoPlayer
                        src={latestItem.mediaUrl}
                        className="absolute inset-0 w-full h-full object-contain"
                        autoPlay
                        loop
                        muted
                        controls={false}
                        playsInline
                      />
                    </div>
                  ) : (
                    <img
                      src={latestItem.mediaUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-all duration-500"
                      referrerPolicy="no-referrer"
                    />
                  )}

                  <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80 pointer-events-none" />

                  <div className="absolute top-2.5 left-2.5 z-10">
                    <div className={`w-8 h-8 rounded-full p-[2px] ${group.hasUnread ? 'bg-indigo-500' : 'bg-gray-400'} shadow-md overflow-hidden`}>
                      {renderAuthorAvatar(group.authorAvatar, group.authorName, "w-full h-full")}
                    </div>
                  </div>

                  {group.items.length > 1 && (
                    <div className="absolute top-2.5 right-2.5 z-10 bg-[var(--somluul-primary)]/90 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-full shadow-md backdrop-blur-xs flex items-center gap-0.5">
                      <span>{group.items.length}</span>
                    </div>
                  )}

                  <div className="absolute bottom-2.5 inset-x-2.5 z-10">
                    <p className="text-[11px] font-extrabold text-white truncate shadow-xs">
                      {group.authorName}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* FACEBOOK STYLE COMPOSER BOX — exact FB layout (order-1 = above stories) */}
        <form
          onSubmit={handleCreatePost}
          className="order-1 feed-card bg-white dark:bg-[var(--sl-bg-card)] border border-gray-200/80 dark:border-[var(--sl-border)] rounded-xl sm:rounded-2xl p-3 shadow-sm"
        >
          {/* Hidden native selectors */}
          <input type="file" ref={fileInputRef} className="hidden" accept="image/*,video/*" multiple onChange={handleImageFileChange} />
          <input type="file" ref={videoInputRef} className="hidden" accept="video/*,image/*" multiple onChange={handleVideoFileChange} />
          
          {/* Row 1: Avatar + pill input + Live / Photo / Reel icons (Facebook exact) */}
          <div className="flex gap-2 items-center">
            {renderAuthorAvatar(user?.avatar, 'My avatar', 'w-10 h-10 shrink-0')}
            {!composerExpanded ? (
              <button
                type="button"
                onClick={() => setComposerExpanded(true)}
                className="grow min-w-0 text-left bg-[var(--sl-bg)] dark:bg-[#3a3b3c] rounded-full px-4 py-2.5 text-[15px] text-[#65676b] dark:text-gray-400 hover:bg-[#e4e6eb] dark:hover:bg-[#4e4f50] transition-colors cursor-text truncate"
              >
                {t('mind_placeholder')}
              </button>
            ) : null}
            {/* Live / Photo / Reel icons — Facebook style on the right of the pill */}
            <div className="flex items-center gap-0 shrink-0">
              <button
                type="button"
                onClick={() => { setComposerExpanded(true); triggerVideoUpload(); }}
                className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] transition-colors"
                title={language === 'so' ? 'Muuqaal toos ah' : 'Live video'}
              >
                <Video size={22} className="text-[#f3425f]" />
              </button>
              <button
                type="button"
                onClick={() => { setComposerExpanded(true); triggerImageUpload(); }}
                className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] transition-colors"
                title={language === 'so' ? 'Sawir/Muuqaal' : 'Photo/video'}
              >
                <Image size={22} className="text-[#45bd62]" />
              </button>
              <button
                type="button"
                onClick={() => { setComposerExpanded(true); setPostType(postType === 'audio' ? 'text' : 'audio'); }}
                className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] transition-colors"
                title={language === 'so' ? 'Reel' : 'Reel'}
              >
                <Play size={20} className="text-[#f02849]" fill="currentColor" />
              </button>
            </div>
          </div>

          {/* Expanded composer when clicked / typing / media */}
          {composerExpanded && (
            <div className="mt-3 space-y-3">
              <textarea
                id="feed-composer-input"
                placeholder=                {t('mind_placeholder')}
                rows={3}
                autoFocus
                className="w-full bg-transparent border-0 px-1 py-1 text-[16px] text-[#050505] dark:text-[#e4e6eb] placeholder-[#65676b] focus:outline-none focus:ring-0 resize-none min-h-[72px] leading-6"
                value={newPostContent}
                onChange={(e) => setNewPostContent(e.target.value.slice(0, FB_MAX_TEXT_LENGTH))}
                maxLength={FB_MAX_TEXT_LENGTH}
              />
              {newPostContent.length > 0 && (
                <p className={`text-[10px] text-right font-mono ${newPostContent.length > FB_MAX_TEXT_LENGTH - 500 ? 'text-amber-500' : 'text-gray-400'}`}>
                  {newPostContent.length.toLocaleString()} / {FB_MAX_TEXT_LENGTH.toLocaleString()}
                </p>
              )}
            </div>
          )}
          {!composerExpanded && (
            <textarea id="feed-composer-input" className="sr-only" readOnly value="" onFocus={() => setComposerExpanded(true)} />
          )}

          {/* Multiple Attached Media Previews */}
          {attachedMediaList.length > 0 && (
            <div className="pl-12 grid grid-cols-2 sm:grid-cols-3 gap-3 mb-2">
              {attachedMediaList.map((item, index) => (
                <div key={index} className="relative rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 aspect-video flex items-center justify-center shadow-xs">
                  {(item.type === 'image' || item.mediaType === 'image' || ((!item.type && !item.mediaType) && !(typeof item.url === 'string' && /\.(mp4|webm|mov|mkv|avi)(\?|$)/i.test(item.url)))) && (
                    <img src={item.url} alt="preview" className="w-full h-full object-cover" />
                  )}
                  {(item.type === 'video' || item.mediaType === 'video' || (typeof item.url === 'string' && /\.(mp4|webm|mov|mkv)(\?|$)/i.test(item.url))) && (
                    <div className="relative w-full h-full bg-black flex items-center justify-center">
                      <VideoPlayer src={item.url} controls={false} className="max-w-full max-h-full" />
                      <div className="absolute inset-0 bg-black/20 flex items-center justify-center pointer-events-none">
                        <Video size={20} className="text-white" />
                      </div>
                    </div>
                  )}
                  {item.type === 'audio' && (
                    <div className="text-center p-2">
                      <Music size={20} className="mx-auto text-indigo-500" />
                      <span className="text-[10px] text-gray-500 font-bold block mt-1 truncate max-w-full">Audio file</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAttachedMediaList(prev => prev.filter((_, i) => i !== index));
                    }}
                    className="absolute top-1 right-1 bg-black/75 hover:bg-black text-white rounded-full p-1 shadow-md hover:scale-110 transition-all cursor-pointer z-10"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Conditional image URL preview (Only when no attached files) */}
          {attachedMediaList.length === 0 && postType === 'image' && (
            <div className="pl-12 space-y-2">
              {imageLink ? (
                <div className="relative w-fit rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 max-h-[220px]">
                  <img src={imageLink} alt="Selected preview" className="object-cover max-h-[220px] max-w-full rounded-xl" />
                  <button
                    type="button"
                    onClick={() => { setImageLink(''); setPostType('text'); }}
                    className="absolute top-2 right-2 bg-black/75 hover:bg-black text-white rounded-full p-1.5 shadow"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <input
                  type="text"
                  placeholder="Paste custom image URL here..."
                  className="w-full text-xs bg-gray-50 dark:bg-[var(--sl-bg-muted)] border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-gray-900 dark:text-white focus:outline-none"
                  value={imageLink}
                  onChange={(e) => setImageLink(e.target.value)}
                />
              )}
            </div>
          )}

          {/* Conditional video URL preview (Only when no attached files) */}
          {attachedMediaList.length === 0 && postType === 'video' && (
            <div className="pl-12 space-y-2">
              {imageLink ? (
                <div className="relative w-fit rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 max-h-[220px] bg-black">
                  <VideoPlayer src={imageLink} controls className="max-h-[220px] max-w-full rounded-xl" />
                  <button
                    type="button"
                    onClick={() => { setImageLink(''); setPostType('text'); }}
                    className="absolute top-2 right-2 bg-black/75 hover:bg-black text-white rounded-full p-1.5 shadow-lg"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <input
                  type="text"
                  placeholder="Paste video source URL (mp4)..."
                  className="w-full text-xs bg-gray-50 dark:bg-[var(--sl-bg-muted)] border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-gray-900 dark:text-white focus:outline-none"
                  value={imageLink}
                  onChange={(e) => setImageLink(e.target.value)}
                />
              )}
            </div>
          )}

          {/* Conditional audio URL */}
          {attachedMediaList.length === 0 && postType === 'audio' && (
            <div className="pl-12">
              <input
                type="text"
                placeholder="Paste MP3 audio source URL..."
                className="w-full text-xs bg-gray-50 dark:bg-[var(--sl-bg-muted)] border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-gray-900 dark:text-white focus:outline-none"
                value={imageLink}
                onChange={(e) => setImageLink(e.target.value)}
              />
            </div>
          )}

          {/* FB-style action row — only when expanded */}
          {composerExpanded && (
            <div className="flex justify-between items-center border-t border-gray-200 dark:border-[var(--sl-border)] pt-3 mt-1">
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={triggerVideoUpload}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-[#65676b] dark:text-gray-300 hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] transition-colors"
                >
                  <Video size={18} className="text-[#f3425f]" />
                  <span className="hidden sm:inline">{language === 'so' ? 'Toos ah' : 'Live'}</span>
                </button>
                <button
                  type="button"
                  onClick={triggerImageUpload}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-[#65676b] dark:text-gray-300 hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] transition-colors"
                >
                  <Image size={18} className="text-[#45bd62]" />
                  <span className="hidden sm:inline">{language === 'so' ? 'Sawir' : 'Photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPostType(postType === 'audio' ? 'text' : 'audio')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-[#65676b] dark:text-gray-300 hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] transition-colors"
                >
                  <Smile size={18} className="text-[#f7b928]" />
                  <span className="hidden sm:inline">{language === 'so' ? 'Dareen' : 'Feeling'}</span>
                </button>
              </div>
              <button
                type="submit"
                disabled={isPublishingPost || (!newPostContent.trim() && attachedMediaList.length === 0 && !imageLink)}
                className="bg-[var(--somluul-primary)] hover:bg-[#0854d4] text-white text-[15px] font-bold px-8 py-1.5 rounded-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isPublishingPost ? (language === 'so' ? 'Waa la daabacayaa…' : 'Posting…') : (language === 'so' ? 'Daabac' : 'Post')}
              </button>
            </div>
          )}
        </form>

        {/* FEED POSTS LIST */}
        <div className="order-3 space-y-4">
          {feedError ? (
            <div className="feed-card bg-white dark:bg-[var(--sl-bg-card)] border border-gray-200 dark:border-[var(--sl-border)] rounded-xl p-10 text-center space-y-3">
              <MessageSquare size={32} className="text-red-300 dark:text-red-600 mx-auto" />
              <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">{feedError}</p>
              <button
                type="button"
                onClick={() => { setIsLoading(true); fetchPosts(1, false); }}
                className="mt-2 px-4 py-2 rounded-lg bg-[var(--somluul-primary)] text-white text-sm font-semibold hover:brightness-110"
              >
                {language === 'so' ? 'Isku day mar kale' : 'Try again'}
              </button>
            </div>
          ) : isLoading ? (
            <div className="space-y-4" role="status" aria-label={language === 'so' ? 'Qoraallada waa la soo rarayaa' : 'Loading posts'}>
              {[0, 1, 2].map(item => (
                <div key={item} className="feed-card somluul-feed-skeleton-card p-4">
                  <div className="flex items-center gap-3">
                    <div className="sl-skeleton w-11 h-11 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="sl-skeleton h-3 w-32" />
                      <div className="sl-skeleton h-2.5 w-20" />
                    </div>
                  </div>
                  <div className="sl-skeleton h-3 w-4/5 mt-5" />
                  <div className="sl-skeleton h-3 w-2/5 mt-2" />
                  <div className="sl-skeleton h-48 sm:h-64 mt-4 rounded-xl" />
                  <div className="flex gap-3 mt-4">
                    <div className="sl-skeleton h-8 flex-1 rounded-full" />
                    <div className="sl-skeleton h-8 flex-1 rounded-full" />
                    <div className="sl-skeleton h-8 flex-1 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : posts.length === 0 ? (
            <div className="feed-card bg-white dark:bg-[var(--sl-bg-card)] border border-gray-200 dark:border-[var(--sl-border)] rounded-xl p-10 text-center space-y-3">
              <MessageSquare size={32} className="text-gray-300 dark:text-gray-600 mx-auto" />
              <p className="text-sm font-semibold text-gray-500 dark:text-gray-400">{t('no_posts_yet')}</p>
              <p className="text-xs text-gray-400">{t('be_first_post')}</p>
              <button
                type="button"
                onClick={() => { setIsLoading(true); fetchPosts(1, false); }}
                className="mt-2 px-4 py-2 rounded-lg bg-gray-100 dark:bg-gray-700 text-sm font-semibold"
              >
                {language === 'so' ? 'Cusboonaysii' : 'Refresh'}
              </button>
            </div>
          ) : (
            posts.filter(p => !hiddenPostIds.includes(p.id)).map(p => (
              <div
                key={p.id}
                className={`feed-card bg-white dark:bg-[var(--sl-bg-card)] border border-gray-200/80 dark:border-[var(--sl-border)] rounded-xl sm:rounded-2xl shadow-sm overflow-hidden transition-shadow hover:shadow-md border-b border-gray-200 dark:border-[var(--sl-border)] sm:border-b-0 ${
                  isVideoSource(p.mediaUrl, p.mediaType) || p.mediaList?.some(item => isVideoSource(item.url, item.mediaType || item.type))
                    ? 'feed-video-post'
                    : ''
                }`}
              >
                {/* Post Header */}
                <div className="flex justify-between items-center px-4 pt-3 pb-2">
                  <div 
                    className="flex gap-3 cursor-pointer group"
                    onClick={() => onViewProfile && onViewProfile(p.author.handle)}
                  >
                    {renderAuthorAvatar(p.author.avatar, p.author.name)}
                    <div>
                      <div className="flex items-center gap-1">
                        <span className="font-extrabold text-sm text-gray-900 dark:text-white leading-tight group-hover:underline">
                          {p.author.name}
                        </span>
                        {authToken && !isOwnPost(p) && (getPostAuthorId(p) || getDisplayHandle(p.author.handle)) && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void toggleFollowPostAuthor(p);
                            }}
                            disabled={pendingFollowIds.has(getPostAuthorId(p) || p.author.handle || p.id)}
                            aria-pressed={isFollowingPostAuthor(p) === true}
                            className="text-[13px] font-bold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-60"
                          >
                            {isFollowingPostAuthor(p) ? t('profile_following') : t('profile_follow')}
                          </button>
                        )}
                        {p.author.verified && (
                          <span className="w-4 h-4 rounded-full bg-indigo-500 flex items-center justify-center text-white text-[9px] font-bold shadow-xs" title="Verified Account">✓</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-400 dark:text-gray-500">
                        {getDisplayHandle(p.author.handle) && (
                          <>
                            <span>@{getDisplayHandle(p.author.handle)}</span>
                            <span>•</span>
                          </>
                        )}
                        <span>{formatTimeAgo(p.created_at, language)}</span>
                        <span>•</span>
                        <Globe size={11} className="text-gray-400" />
                      </div>
                    </div>
                  </div>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenPostMenuId(openPostMenuId === p.id ? null : p.id)}
                      className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-full p-1.5 hover:bg-gray-50 dark:hover:bg-gray-800 transition-all"
                    >
                      <MoreHorizontal size={18} />
                    </button>
                    {openPostMenuId === p.id && (
                      <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-[#1a2235] border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl z-30 py-1 text-left animate-fade-in">
                        <button type="button" onClick={() => { triggerSharePost(p); setOpenPostMenuId(null); }} className="w-full px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 text-left">Copy / Share</button>
                        <button type="button" onClick={() => hidePost(p.id)} className="w-full px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 text-left">Hide post</button>
                        <button type="button" onClick={() => { setReportTarget({ type: 'post', id: p.id }); setOpenPostMenuId(null); }} className="w-full px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-left">Report post</button>
                        {p.author?.id && (
                          <button type="button" onClick={() => { setReportTarget({ type: 'user', id: p.author.id! }); setOpenPostMenuId(null); }} className="w-full px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-left">Report user</button>
                        )}
                        {(() => {
                          const myHandle = (user?.username || user?.email?.split('@')[0] || '').toLowerCase();
                          const postHandle = (p.author?.handle || '').toLowerCase();
                          const canManage =
                            p.author?.id === user?.id ||
                            (!!myHandle && postHandle === myHandle) ||
                            user?.role === 'admin' ||
                            user?.role === 'admin';
                          if (!canManage) return null;
                          return (
                            <>
                              <button type="button" onClick={() => togglePinPost(p.id)} className="w-full px-3 py-2 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 text-left border-t border-gray-100 dark:border-gray-800">
                                {(p as any).isPinned ? 'Unpin post' : 'Pin post'}
                              </button>
                              <button type="button" onClick={() => deleteOwnPost(p.id)} className="w-full px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 text-left border-t border-gray-100 dark:border-gray-800">Delete</button>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>

                {(p as any).isPinned && (
                  <p className="text-[11px] font-semibold text-[#65676b] dark:text-[#b0b3b8] px-4 pb-1 flex items-center gap-1">📌 Pinned post</p>
                )}
                {/* Text Content */}
                {p.content && (
                  <p className="text-[15px] text-[#050505] dark:text-[#e4e6eb] leading-[1.3333] whitespace-pre-wrap px-4 pb-3">
                    {p.content}
                  </p>
                )}

                {/* Media Attachments */}
                {p.mediaList && p.mediaList.length > 0 ? (
                  <div className={`grid gap-0.5 mb-0 overflow-hidden bg-black/5 dark:bg-black/20 ${
                    p.mediaList.length === 1 
                      ? 'grid-cols-1' 
                      : p.mediaList.length === 2 
                        ? 'grid-cols-2' 
                        : 'grid-cols-2 sm:grid-cols-3'
                  }`}>
                    {p.mediaList.map((item, index) => {
                      const isVideoAttachment = item.type === 'video' || item.mediaType === 'video' ||
                        (typeof item.url === 'string' && /\.(mp4|webm|mov|mkv|avi)(\?|$)/i.test(item.url));
                      return (
                      <div 
                        key={index} 
                        className={`relative w-full overflow-hidden border border-gray-100 dark:border-gray-800 bg-black flex items-center justify-center ${
                          p.mediaList!.length === 1
                            ? `${isVideoAttachment ? 'aspect-[4/5] md:aspect-video max-h-[85vh]' : 'max-h-[70vh]'} rounded-xl`
                            : 'aspect-square rounded-lg'
                        }`}
                      >
                        {(item.type === 'image' || item.mediaType === 'image' || ((!item.type && !item.mediaType) && !(typeof item.url === 'string' && /\.(mp4|webm|mov|mkv|avi)(\?|$)/i.test(item.url)))) && (
                          <img
                            src={item.url}
                            alt="Attachment"
                            onClick={() => setPreviewMediaModal({ url: item.url, type: 'image', title: p.content })}
                            className={`w-full object-contain cursor-pointer ${p.mediaList!.length === 1 ? 'max-h-[70vh]' : 'h-full'}`}
                            referrerPolicy="no-referrer"
                          />
                        )}
                        {isVideoAttachment && (
                          <div className="w-full h-full bg-black flex items-center justify-center relative">
                            <VideoPlayer 
                              src={item.url} 
                              controls={false}
                              maxHeight="85vh"
                              objectFit="cover"
                              className="h-full w-full rounded-lg object-cover"
                              autoPlayOnView
                              playsInline 
                              preload="metadata"
                            />
                            <button
                              type="button"
                              aria-label={language === 'so' ? 'Daawo muuqaalka' : 'Watch video'}
                              onClick={() => openFeedVideo(p, item.url, index)}
                              className="absolute inset-0 z-10 cursor-pointer"
                            >
                              <span className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-1 ring-white/40">
                                <Maximize2 size={17} />
                              </span>
                            </button>
                          </div>
                        )}
                        {item.type === 'audio' && (
                          <div className="p-3 w-full text-center flex flex-col justify-center items-center">
                            <Music size={24} className="text-indigo-500 mb-1" />
                            <audio src={item.url} controls className="w-full h-8" />
                          </div>
                        )}
                      </div>
                    )})}
                  </div>
                ) : (
                  <>
                    {(() => {
                      const isVideoUrl = p.mediaType === 'video' || (typeof p.mediaUrl === 'string' && (p.mediaUrl.startsWith('data:video') || p.mediaUrl.includes('.mp4') || p.mediaUrl.includes('.webm') || p.mediaUrl.includes('.mov') || p.mediaUrl.includes('.mkv') || p.mediaUrl.includes('.avi')));
                      const isAudioUrl = p.mediaType === 'audio' || (typeof p.mediaUrl === 'string' && (p.mediaUrl.startsWith('data:audio') || p.mediaUrl.includes('.mp3') || p.mediaUrl.includes('.wav') || p.mediaUrl.includes('.m4a') || p.mediaUrl.includes('.ogg')));

                      if (isVideoUrl && p.mediaUrl) {
                        return (
                          <div className="w-full rounded-xl overflow-hidden mb-4 border border-gray-100 dark:border-gray-800/40 bg-black aspect-[4/5] md:aspect-video max-h-[85vh] flex items-center justify-center shadow-inner relative">
                            <VideoPlayer 
                              src={p.mediaUrl} 
                              controls={false}
                              maxHeight="85vh"
                              objectFit="cover"
                              className="h-full w-full rounded-xl object-cover"
                              autoPlayOnView
                              playsInline 
                              preload="metadata"
                            />
                            <button
                              type="button"
                              aria-label={language === 'so' ? 'Daawo muuqaalka' : 'Watch video'}
                              onClick={() => openFeedVideo(p, p.mediaUrl!, -1)}
                              className="absolute inset-0 z-10 cursor-pointer"
                            >
                              <span className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-1 ring-white/40">
                                <Maximize2 size={17} />
                              </span>
                            </button>
                          </div>
                        );
                      }

                      if (isAudioUrl && p.mediaUrl) {
                        return (
                          <div className="bg-gray-50 dark:bg-[var(--sl-bg-muted)]/60 p-3.5 rounded-xl mb-4 flex items-center gap-3 border border-gray-150 dark:border-gray-800">
                            <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                              <Music size={18} />
                            </div>
                            <div className="grow min-w-0">
                              <div className="text-xs font-bold text-gray-700 dark:text-gray-300">SomLuul Audio Attachment</div>
                              <audio controls className="w-full h-8 mt-1.5 focus:outline-none">
                                <source src={p.mediaUrl} />
                              </audio>
                            </div>
                          </div>
                        );
                      }

                      if (p.mediaUrl) {
                        return (
                          <div
                            onClick={() => setPreviewMediaModal({ url: p.mediaUrl, type: 'image', title: p.content })}
                            className="w-full flex items-center justify-center rounded-xl overflow-hidden mb-4 border border-gray-100 dark:border-gray-800/40 bg-black cursor-pointer hover:opacity-95 transition-opacity"
                          >
                            <img
                              src={p.mediaUrl}
                              alt=""
                              className="w-full max-h-[70vh] object-contain cursor-pointer"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const el = e.currentTarget;
                                el.style.display = 'none';
                                const parent = el.parentElement;
                                if (parent && !parent.querySelector('[data-media-err]')) {
                                  const d = document.createElement('div');
                                  d.setAttribute('data-media-err', '1');
                                  d.className = 'p-6 text-center text-xs text-gray-500';
                                  d.textContent = 'Media lama soo rarayn (URL xumaaday). Mar kale soo geli.';
                                  parent.appendChild(d);
                                }
                              }}
                            />
                          </div>
                        );
                      }

                      return null;
                    })()}
                  </>
                )}

                {/* Sponsored Tag */}
                {p.isSponsored && (
                  <div className="flex items-center gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[9px] font-extrabold px-2.5 py-1 rounded-lg w-fit mb-4 uppercase tracking-wider border border-amber-500/20">
                    <Sparkles size={11} className="animate-spin-slow" />
                    <span>{t('sponsored_label')}</span>
                  </div>
                )}

                {/* Post Stats Counters */}
                <div className="flex justify-between items-center text-[13px] text-[#65676b] dark:text-[#b0b3b8] px-4 py-2.5 border-t border-gray-100 dark:border-[var(--sl-border)]">
                  {(() => {
                    const activeReactions = (Object.keys(REACTION_META) as ReactionKind[])
                      .filter(kind => (p.reactions?.[kind]?.length || 0) > 0)
                      .slice(0, 3);
                    const visibleReactions = activeReactions.length ? activeReactions : (p.likes > 0 ? ['like' as ReactionKind] : []);
                    return p.likes > 0 ? (
                      <div className="flex items-center gap-1" aria-label={`${p.likes} reactions`}>
                        <div className="flex -space-x-1">
                          {visibleReactions.map(kind => (
                            <span
                              key={kind}
                              className={`w-4 h-4 rounded-full ${kind === 'like' ? 'bg-blue-500' : kind === 'love' ? 'bg-red-500' : 'bg-amber-500'} flex items-center justify-center text-white text-[8px] font-bold border border-white dark:border-gray-900`}
                            >
                              {REACTION_META[kind].emoji}
                            </span>
                          ))}
                        </div>
                        <span className="text-[13px] text-[#65676b] dark:text-[#b0b3b8] ml-1.5">{p.likes}</span>
                      </div>
                    ) : <span />;
                  })()}
                  <div className="flex gap-3 text-[13px] text-[#65676b] dark:text-[#b0b3b8]">
                    <button type="button" onClick={() => openComments(p.id)} className="hover:underline">
                      {p.comments.length} {t('comments_title')}
                    </button>
                    <span>{p.shares} {language === 'so' ? 'wadaag' : 'shares'}</span>
                  </div>
                </div>

                {/* Action Reaction Buttons (Facebook Style) */}
                <div className="flex items-stretch border-t border-gray-200 dark:border-[var(--sl-border)] mx-0 px-1 gap-0">
                  <div className="relative grow">
                    {reactionPickerFor === p.id && (
                      <div className="absolute bottom-full left-0 mb-2 flex gap-1 bg-white dark:bg-[#1a2235] border border-gray-200 dark:border-gray-700 rounded-full px-2 py-1.5 shadow-xl z-20 animate-fade-in">
                        {(Object.keys(REACTION_META) as ReactionKind[]).map((rk) => (
                          <button
                            key={rk}
                            type="button"
                            title={REACTION_META[rk].label}
                            onClick={() => toggleLike(p.id, rk)}
                            className="text-xl hover:scale-125 transition-transform px-1"
                          >
                            {REACTION_META[rk].emoji}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-stretch">
                    <button
                      type="button"
                      onClick={() => toggleLike(p.id, ((p as any).myReaction as ReactionKind) || 'like')}
                      onContextMenu={(e) => { e.preventDefault(); setReactionPickerFor(reactionPickerFor === p.id ? null : p.id); }}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[13px] font-semibold rounded-lg transition-colors ${
                        (p as any).myReaction
                          ? REACTION_META[((p as any).myReaction as ReactionKind)]?.color + ' bg-[var(--sl-bg)] dark:bg-[#3a3b3c]'
                          : 'text-[#65676b] dark:text-[#b0b3b8] hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c]'
                      }`}
                    >
                      {(p as any).myReaction && (p as any).myReaction !== 'like'
                        ? <span className="text-base leading-none">{REACTION_META[(p as any).myReaction as ReactionKind]?.emoji}</span>
                        : <ThumbsUp size={17} fill={(p as any).myReaction === 'like' ? 'currentColor' : 'none'} />}
                      <span>{(p as any).myReaction ? REACTION_META[(p as any).myReaction as ReactionKind]?.label : t('like')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReactionPickerFor(reactionPickerFor === p.id ? null : p.id)}
                      aria-label={language === 'so' ? 'Dooro falcelin' : 'Choose a reaction'}
                      className="px-2 text-[#65676b] dark:text-[#b0b3b8] hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] rounded-lg"
                      title="More reactions"
                    >
                      ▾
                    </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      openComments(p.id);
                    }}
                    className="flex items-center justify-center gap-1.5 grow py-2.5 text-[13px] font-semibold text-[#65676b] dark:text-[#b0b3b8] hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] rounded-lg transition-colors"
                  >
                    <MessageCircle size={16} />
                    <span>{t('comment')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => triggerSharePost(p)}
                    className="flex items-center justify-center gap-1.5 grow py-2.5 text-[13px] font-semibold text-[#65676b] dark:text-[#b0b3b8] hover:bg-[var(--sl-bg)] dark:hover:bg-[#3a3b3c] rounded-lg transition-colors"
                  >
                    <Share2 size={16} />
                    <span>{t('share')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void toggleSave(p.id);
                    }}
                    disabled={savingPostIds.has(p.id)}
                    aria-label={p.isSaved
                      ? (language === 'so' ? 'Ka saar qoraalka kaydsan' : 'Remove saved post')
                      : (language === 'so' ? 'Kaydi qoraalkan' : 'Save post')}
                    aria-pressed={!!p.isSaved}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl transition-all disabled:opacity-60 ${p.isSaved ? 'text-amber-500 bg-amber-50/20' : 'text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}
                    title={p.isSaved
                      ? (language === 'so' ? 'Ka saar qoraalka kaydsan' : 'Remove saved post')
                      : (language === 'so' ? 'Kaydi qoraalkan' : 'Save post')}
                  >
                    <Bookmark size={15} fill={p.isSaved ? 'currentColor' : 'none'} />
                  </button>
                </div>

              </div>
            ))
          )}
        </div>
      </div>

      {/* 3. RIGHT COLUMN: Sponsors, Storage & Active Friends (Visible on LG screens) */}
      <div className="hidden lg:flex flex-col space-y-6 lg:col-span-1">
        
        {/* RECENT STORAGE FILES SHORTCUT */}
        {authToken && (
          <div className="bg-white dark:bg-[var(--sl-bg-card)] border border-gray-150 dark:border-gray-800/80 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex justify-between items-center border-b border-gray-100 dark:border-gray-800 pb-2.5">
              <div className="flex items-center gap-2">
                <HardDrive size={16} className="text-indigo-500" />
                <h3 className="text-xs font-bold text-gray-800 dark:text-gray-200 uppercase tracking-widest">
                  {t('nav_storage')}
                </h3>
              </div>
              {onGoToStorage && (
                <button
                  onClick={onGoToStorage}
                  className="text-[10px] text-indigo-500 hover:text-indigo-600 font-extrabold uppercase hover:underline"
                >
                  {t('nav_storage')}
                </button>
              )}
            </div>

            {loadingFiles ? (
              <div className="flex justify-center py-4">
                <span className="text-xs text-gray-400 animate-pulse">Loading...</span>
              </div>
            ) : userFiles.length === 0 ? (
              <div className="text-center py-5 space-y-2">
                <FileText size={24} className="text-gray-300 dark:text-gray-600 mx-auto" />
                <p className="text-[11px] text-gray-400 leading-normal">Ma jiraan faylal dhawaan la geliyay.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[180px] overflow-y-auto pr-0.5 scrollbar-thin">
                {userFiles.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between p-2 rounded-xl bg-gray-50 dark:bg-[var(--sl-bg-muted)]/30 hover:bg-gray-100/60 dark:hover:bg-[#1f293d]/80 border border-gray-100/50 dark:border-gray-800/20 transition-all"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                      <div className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-500 shrink-0">
                        <FileText size={13} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-700 dark:text-gray-300 truncate" title={file.original_name}>
                          {file.original_name}
                        </p>
                        <p className="text-[9px] text-gray-400">
                          {parseFloat((file.file_size / (1024 * 1024)).toFixed(2))} MB
                        </p>
                      </div>
                    </div>
                    {onDownloadFile && (
                      <button
                        onClick={() => onDownloadFile(file)}
                        className="p-1.5 bg-indigo-500 hover:bg-[var(--somluul-primary)] text-white rounded-lg transition-all"
                        title="Download"
                      >
                        <Download size={11} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* REAL-LOOKING SOMALI SPONSORS (ADS) */}
        <div className="bg-white dark:bg-[var(--sl-bg-card)] border border-gray-150 dark:border-gray-800/80 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex justify-between items-center border-b border-gray-100 dark:border-gray-800 pb-2">
            <span className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest">{t('sponsored_ads_title')}</span>
            <span className="text-[9px] text-gray-400 font-medium">{t('verified_ad_network')}</span>
          </div>

          <div className="space-y-4">
            {/* Dahabshiil Transfer Ad */}
            <div className="group cursor-pointer block">
              <div className="relative h-28 rounded-xl overflow-hidden mb-2 border border-gray-100 dark:border-gray-800">
                <img
                  src="/somluul_logo.png"
                  alt="Dahabshiil Money Transfer"
                  className="w-full h-full object-cover group-hover:scale-103 transition-all duration-500"
                />
                <div className="absolute top-2 left-2 bg-black/70 text-white text-[8px] font-extrabold px-1.5 py-0.5 rounded">{t('ad_fast_pay')}</div>
              </div>
              <h4 className="text-xs font-bold text-gray-800 dark:text-gray-200 leading-tight">Dahabshiil Money Transfer</h4>
              <p className="text-[10px] text-gray-400 mt-0.5 leading-snug">{t('ad_transfer_desc')}</p>
            </div>

            {/* SomLuul Premium Pro */}
            <div className="group cursor-pointer block">
              <div className="relative h-28 rounded-xl overflow-hidden mb-2 border border-gray-150 dark:border-gray-800">
                <img
                  src="/somluul_logo.png"
                  alt="SomLuul Storage Pro"
                  className="w-full h-full object-cover group-hover:scale-103 transition-all duration-500"
                />
                <div className="absolute top-2 left-2 bg-[var(--somluul-primary)] text-white text-[8px] font-extrabold px-1.5 py-0.5 rounded">{t('ad_offer')}</div>
              </div>
              <h4 className="text-xs font-bold text-gray-800 dark:text-gray-200 leading-tight">SomLuul Unlimited Cloud Storage</h4>
              <p className="text-[10px] text-gray-400 mt-0.5 leading-snug">{t('ad_storage_desc')}</p>
            </div>
          </div>
        </div>

        {/* ACTIVE CONTACTS & CHAT INITIATOR (Facebook-style Sidebar) */}
        <div className="bg-white dark:bg-[var(--sl-bg-card)] border border-gray-150 dark:border-gray-800/80 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex justify-between items-center border-b border-gray-100 dark:border-gray-800 pb-2">
            <h3 className="text-xs font-extrabold text-gray-800 dark:text-gray-200 uppercase tracking-widest flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
              {t('contacts_online_title')}
            </h3>
            <span className="text-[10px] bg-green-500/10 text-green-600 dark:text-green-400 font-bold px-1.5 py-0.5 rounded">
              5 {t('contacts_active')}
            </span>
          </div>

          <p className="text-[10px] text-gray-450 dark:text-gray-400 leading-relaxed">
            {t('contacts_online_desc')}
          </p>

          <div className="space-y-2.5">
            {onlineContacts.map(contact => (
              <div
                key={contact.id}
                onClick={() => handleOpenChat(contact)}
                className="flex items-center gap-2.5 p-1.5 hover:bg-gray-50 dark:hover:bg-[#1f293d]/50 rounded-xl cursor-pointer transition-all border border-transparent hover:border-gray-100 dark:hover:border-gray-800"
              >
                <div 
                  className="relative hover:scale-105 transition-transform"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onViewProfile) onViewProfile(contact.id);
                  }}
                  title={t('view_profile')}
                >
                  <img
                    src={contact.avatar}
                    alt={contact.name}
                    className="w-8 h-8 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  <span className="absolute bottom-0 right-0 block h-2.5 w-2.5 rounded-full bg-green-500 ring-2 ring-white dark:ring-gray-900" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">{contact.name}</h4>
                  <p className="text-[9px] text-gray-400 truncate">{contact.bio}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

      </div>

      {/* ============================================== */}
      {/* 4. MODALS & POPUPS OR INTERACTIVE PORTALS */}
      {/* ============================================== */}

      {/* A. STORY CREATOR MODAL */}
      <AnimatePresence>
        {showStoryCreator && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[var(--sl-bg-card)] border border-gray-150 dark:border-gray-800 rounded-2xl w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 dark:border-gray-800 shrink-0">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">Ku dar Status / Add Story</h3>
                <button onClick={() => setShowStoryCreator(false)} className="p-1.5 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-white">
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto overscroll-contain min-h-0 flex-1">
                <input type="file" ref={storyFileInputRef} className="hidden" accept="image/*,video/*" onChange={handleStoryFileChange} />
                
                {/* Preview block */}
                {newStoryMedia ? (
                  <div className="relative h-48 rounded-xl overflow-hidden bg-black border border-gray-150 dark:border-gray-800 flex items-center justify-center">
                    {newStoryMediaType === 'video' || newStoryMedia.startsWith('data:video') ? (
                      <VideoPlayer src={newStoryMedia} controls autoPlayOnView className="max-h-full max-w-full" />
                    ) : (
                      <img src={newStoryMedia} alt="Preview" className="w-full h-full object-cover" />
                    )}
                    <button
                      onClick={() => setNewStoryMedia('')}
                      className="absolute top-2.5 right-2.5 p-1 bg-black/70 hover:bg-black text-white rounded-full z-10"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={triggerStoryUpload}
                    className="h-40 border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:border-indigo-500 hover:bg-indigo-50/20 transition-all space-y-2"
                  >
                    <div className="flex gap-2 text-gray-400">
                      <Image size={24} />
                      <Video size={24} className="text-red-500" />
                    </div>
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200">Soo gali Sawir ama Muuqaal (Photo or Video)</span>
                    <span className="text-[10px] text-gray-400">Sawir ilaa 10 MB • Video ilaa 1 GB (Images up to 10 MB • Videos up to 1 GB)</span>
                  </div>
                )}

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                    <Globe size={14} className="text-gray-400" />
                  </div>
                  <input
                    type="text"
                    placeholder="Ama Geli sawir ama video URL halkan..."
                    className="w-full text-xs bg-gray-50 dark:bg-[var(--sl-bg-muted)] border border-gray-200 dark:border-gray-850 rounded-xl pl-9 pr-3 py-3 text-gray-900 dark:text-white placeholder-gray-450 focus:outline-none"
                    value={customStoryUrl}
                    onChange={(e) => setCustomStoryUrl(e.target.value)}
                  />
                </div>

                <div className="bg-indigo-500/5 p-3 rounded-xl border border-indigo-500/10 text-[10px] text-indigo-600 dark:text-indigo-400 leading-normal">
                  Sheekadaadu (Story/Status) waxay u muuqan doontaa dhammaan bulshada SomLuul.
                </div>
              </div>

              <div className="px-5 py-4 bg-gray-50 dark:bg-[#111724]/60 border-t border-gray-100 dark:border-gray-800 flex justify-end gap-2.5 shrink-0">
                <button
                  onClick={() => setShowStoryCreator(false)}
                  className="px-4 py-2 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 rounded-xl text-xs font-bold"
                >
                  Abbaar / Cancel
                </button>
                <button
                  onClick={handlePublishStory}
                  disabled={isCreatingStory}
                  className="px-4 py-2 bg-[var(--somluul-primary)] hover:brightness-110 text-white rounded-xl text-xs font-bold shadow-md disabled:opacity-50"
                >
                  {isCreatingStory ? 'Publishing...' : 'Daabac Status / Publish Story'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* B. DETAILED STORY PLAYER BACKDROP */}
      {activeStoryGroup && (
        <div className="fixed inset-0 bg-black/95 z-50 flex items-center justify-center p-4">
          <div className="relative w-full max-w-sm h-[85vh] rounded-3xl overflow-hidden bg-gray-950 flex flex-col justify-between shadow-2xl border border-gray-800">
            {/* Loading top segments bar */}
            <div className="absolute top-3.5 inset-x-4 flex gap-1 z-25">
              {activeStoryGroup.items.map((item, idx) => {
                let fillWidth = '0%';
                if (idx < activeStoryIndex) fillWidth = '100%';
                else if (idx === activeStoryIndex) fillWidth = `${storyTimer}%`;

                return (
                  <div key={item.id || idx} className="h-1 bg-white/30 rounded-full grow overflow-hidden">
                    <div className="h-full bg-white transition-all duration-100 ease-linear" style={{ width: fillWidth }} />
                  </div>
                );
              })}
            </div>

            {/* Top Info Header */}
            <div className="absolute top-6 inset-x-0 bg-gradient-to-b from-black/80 via-black/40 to-transparent p-4 flex justify-between items-center z-40">
              <div className="flex items-center gap-2">
                {renderAuthorAvatar(activeStoryGroup.authorAvatar, activeStoryGroup.authorName, "w-8 h-8")}
                <div className="text-left">
                  <span className="text-xs font-bold text-white block leading-none">{activeStoryGroup.authorName}</span>
                  <span className="text-[9px] text-gray-300 font-medium">
                    Status {activeStoryIndex + 1} of {activeStoryGroup.items.length}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {(activeStoryGroup.items[activeStoryIndex]?.authorId === user?.id ||
                  activeStoryGroup.items[activeStoryIndex]?.userId === user?.id) && (
                  <button
                    type="button"
                    aria-label={language === 'so' ? 'Tirtir status-ka' : 'Delete status'}
                    title={language === 'so' ? 'Tirtir status-ka' : 'Delete status'}
                    disabled={deletingStoryId === activeStoryGroup.items[activeStoryIndex]?.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      const story = activeStoryGroup.items[activeStoryIndex];
                      if (story) void handleDeleteStory(story);
                    }}
                    className="text-white bg-red-600/80 hover:bg-red-600 disabled:opacity-50 p-1.5 rounded-full transition-all"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                {(activeStoryGroup.authorName || '').trim().toLowerCase() === (user ? `${user.first_name} ${user.last_name}`.trim().toLowerCase() : '') && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setShowStoryViewers(v => !v); }}
                    className="text-white text-[10px] font-bold bg-white/15 hover:bg-white/25 px-2.5 py-1.5 rounded-full transition-all"
                  >
                    👁 {storyViewers.length}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStoryGroup(null)}
                  className="text-white hover:text-gray-300 bg-white/10 hover:bg-white/20 p-1.5 rounded-full transition-all"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            {showStoryViewers && (
              <div className="absolute top-16 right-4 z-40 w-56 max-h-48 overflow-y-auto bg-black/85 border border-white/10 rounded-xl p-2 text-left shadow-xl">
                <p className="text-[10px] font-bold text-white/70 px-2 py-1 uppercase tracking-wider">Viewers</p>
                {storyViewers.length === 0 ? (
                  <p className="text-[11px] text-white/50 px-2 py-2">No views yet</p>
                ) : storyViewers.map((v: any) => (
                  <div key={v.userId || v.viewed_at} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/10">
                    <div className="w-6 h-6 rounded-full bg-[var(--somluul-primary)] text-white text-[10px] font-bold flex items-center justify-center shrink-0 overflow-hidden">
                      {v.avatar ? <img src={v.avatar} className="w-full h-full object-cover" alt="" /> : (v.name || '?')[0]}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-white truncate">{v.name}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Navigation Tap Overlay (Left & Right) */}
            <div
              className="absolute inset-y-0 left-0 w-1/3 z-30 cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                if (activeStoryIndex > 0) {
                  setActiveStoryIndex(prev => prev - 1);
                  setStoryTimer(0);
                } else {
                  setActiveStoryGroup(null);
                }
              }}
            />
            <div
              className="absolute inset-y-0 right-0 w-1/3 z-30 cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                if (activeStoryIndex < activeStoryGroup.items.length - 1) {
                  setActiveStoryIndex(prev => prev + 1);
                  setStoryTimer(0);
                } else {
                  setActiveStoryGroup(null);
                }
              }}
            />

            {/* Core Story Image/Video */}
            {(() => {
              const currentStoryItem = activeStoryGroup.items[activeStoryIndex];
              if (!currentStoryItem) return null;
              const isVideo = currentStoryItem.mediaType === 'video' || (typeof currentStoryItem.mediaUrl === 'string' && (currentStoryItem.mediaUrl.startsWith('data:video') || currentStoryItem.mediaUrl.includes('.mp4') || currentStoryItem.mediaUrl.includes('.webm') || currentStoryItem.mediaUrl.includes('.mov')));
              return isVideo ? (
                <VideoPlayer src={currentStoryItem.mediaUrl} controls autoPlayOnView className="w-full h-full object-cover" playsInline />
              ) : (
                <img src={currentStoryItem.mediaUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              );
            })()}

            {/* Bottom Info and action */}
            <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent p-5 text-center z-20 space-y-2 pointer-events-none">
              <span className="text-[10px] text-gray-300 font-medium bg-black/40 px-3 py-1.5 rounded-full inline-block backdrop-blur-md">
                Taabo dhinaca bidix ama xaq si aad status kale u aragto
              </span>
            </div>
          </div>
          <div className="absolute inset-0 -z-10 cursor-pointer" onClick={() => setActiveStoryGroup(null)}></div>
        </div>
      )}

      {/* C. FACEBOOK-STYLE FLOATING CHAT BOXES CONTAINER (BOTTOM RIGHT) */}
      <div id="floating-messenger-dock" className="fixed bottom-0 right-4 z-40 hidden sm:flex gap-3 items-end pointer-events-none">
        {activeChats.map(chat => (
          <div
            key={chat.id}
            className={`w-72 bg-white dark:bg-[var(--sl-bg-card)] rounded-t-2xl shadow-2xl border border-gray-150 dark:border-gray-800 transition-all duration-300 flex flex-col pointer-events-auto ${chat.isMinimized ? 'h-11' : 'h-96'}`}
          >
            {/* Chatbox Header */}
            <div className="h-11 bg-[var(--somluul-primary)] text-white px-3 flex items-center justify-between rounded-t-2xl shrink-0 cursor-pointer" onClick={() => toggleMinimizeChat(chat.id)}>
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative shrink-0">
                  <img src={chat.avatar} alt="" className="w-6 h-6 rounded-full object-cover border border-white/20" />
                  <span className="absolute bottom-0 right-0 block h-1.5 w-1.5 rounded-full bg-green-400" />
                </div>
                <span className="text-xs font-bold truncate leading-none">{chat.name}</span>
              </div>
              
              <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                <button onClick={() => toggleMinimizeChat(chat.id)} className="p-1 hover:bg-white/10 rounded transition-all">
                  <Minimize2 size={12} />
                </button>
                <button onClick={() => handleCloseChat(chat.id)} className="p-1 hover:bg-white/10 rounded transition-all">
                  <X size={12} />
                </button>
              </div>
            </div>

            {/* Chatbox body messages */}
            {!chat.isMinimized && (
              <>
                <div
                  className="flex-1 p-3 overflow-y-auto space-y-2.5 bg-gray-50 dark:bg-[#0c111d] scrollbar-thin"
                  ref={el => { chatScrollRefs.current[chat.id] = el; }}
                  style={{ maxHeight: 'calc(24rem - 5.5rem)' }}
                >
                  {chat.messages.map(m => (
                    <div key={m.id} className={`flex ${m.isSelf ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${m.isSelf ? 'bg-[var(--somluul-primary)] text-white rounded-tr-none' : 'bg-gray-200 dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-tl-none'}`}>
                        <p>{m.text}</p>
                        <span className={`text-[8px] mt-0.5 block text-right ${m.isSelf ? 'text-blue-200' : 'text-gray-400'}`}>
                          {m.time}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Chatbox input bar */}
                <div className="p-2 border-t border-gray-150 dark:border-gray-800 bg-white dark:bg-[var(--sl-bg-card)] flex gap-1.5 shrink-0">
                  <input
                    type="text"
                    placeholder="Type message..."
                    className="grow text-xs bg-gray-50 dark:bg-[var(--sl-bg-muted)] border border-gray-150 dark:border-gray-800 rounded-full px-3 py-2 text-gray-900 dark:text-white focus:outline-none"
                    value={chatInputs[chat.id] || ''}
                    onChange={e => setChatInputs({ ...chatInputs, [chat.id]: e.target.value })}
                    onKeyDown={e => e.key === 'Enter' && handleSendChatMessage(chat.id)}
                  />
                  <button
                    onClick={() => handleSendChatMessage(chat.id)}
                    className="p-1.5 bg-[var(--somluul-primary)] hover:brightness-110 text-white rounded-full transition-all shrink-0"
                  >
                    <Send size={12} />
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>

      {/* D. BEAUTIFUL FACEBOOK SHARE INTERACTIVE POPUP */}
      <AnimatePresence>
        {sharingPost && (
          <div className="fixed inset-0 bg-black/55 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[var(--sl-bg-card)] border border-gray-150 dark:border-gray-800 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl p-5 space-y-4"
            >
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-800">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-800 dark:text-gray-200">Share Post</h3>
                <button onClick={() => setSharingPost(null)} className="text-gray-400 hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400">
                Do you want to share {sharingPost.author.handle ? `@${sharingPost.author.handle}` : sharingPost.author.name}'s post with others?
              </p>

              <div className="space-y-2">
                <button
                  onClick={() => confirmShare('timeline')}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-indigo-500/10 hover:text-indigo-500 dark:hover:bg-blue-950/20 text-left cursor-pointer transition-all border border-gray-100 dark:border-gray-800"
                >
                  <Share2 size={15} />
                  <span>Share directly to my timeline</span>
                </button>

                <button
                  onClick={() => confirmShare('messenger')}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-emerald-500/10 hover:text-emerald-500 dark:hover:bg-emerald-950/20 text-left cursor-pointer transition-all border border-gray-100 dark:border-gray-800"
                >
                  <MessageSquare size={15} />
                  <span>Send in private Messenger chat</span>
                </button>

                <button
                  onClick={() => confirmShare('copy')}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-amber-500/10 hover:text-amber-500 dark:hover:bg-amber-950/20 text-left cursor-pointer transition-all border border-gray-100 dark:border-gray-800"
                >
                  <Bookmark size={15} />
                  <span>Copy web link for clipboard</span>
                </button>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setSharingPost(null)}
                  className="px-4 py-2 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 rounded-xl text-xs font-bold"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full-Screen Media Lightbox Preview Modal */}
      {previewMediaModal && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-2 backdrop-blur-md animate-fadeIn"
          onClick={() => setPreviewMediaModal(null)}
        >
          <div className="relative flex w-full max-w-[96vw] max-h-[90vh] flex-col items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewMediaModal(null)}
              className="absolute -top-12 right-0 z-30 text-white hover:text-gray-300 p-2 text-sm font-bold flex items-center gap-1 bg-black/50 rounded-full px-3"
            >
              <X size={18} />
              <span>{language === 'so' ? 'Xir' : 'Close'}</span>
            </button>

            {previewMediaModal.type === 'video' || previewMediaModal.url.includes('.mp4') || previewMediaModal.url.startsWith('data:video') ? (
              <>
                <VideoPlayer src={previewMediaModal.url} controls autoPlay playsInline maxHeight="90vh" className="max-w-[96vw] max-h-[90vh] object-contain rounded-2xl shadow-2xl" />
                {typeof previewMediaModal.videoIndex === 'number' && previewMediaModal.videoIndex >= 0 && feedVideoItems.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label={language === 'so' ? 'Muuqaalkii hore' : 'Previous video'}
                      disabled={previewMediaModal.videoIndex === 0}
                      onClick={() => navigateFeedVideo(-1)}
                      className="absolute left-2 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-1 ring-white/30 disabled:opacity-40"
                    >
                      <ChevronLeft size={25} />
                    </button>
                    <button
                      type="button"
                      aria-label={language === 'so' ? 'Muuqaalka xiga' : 'Next video'}
                      disabled={previewMediaModal.videoIndex >= feedVideoItems.length - 1}
                      onClick={() => navigateFeedVideo(1)}
                      className="absolute right-2 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-1 ring-white/30 disabled:opacity-40"
                    >
                      <ChevronRight size={25} />
                    </button>
                  </>
                )}
              </>
            ) : (
              <img src={previewMediaModal.url} alt="Media preview" className="max-w-[90vw] max-h-[80vh] object-contain rounded-2xl shadow-2xl" />
            )}

            {previewMediaModal.title && (
              <p className="text-white/80 text-xs mt-3 font-semibold text-center max-w-md line-clamp-2">
                {previewMediaModal.title}
              </p>
            )}
          </div>
        </div>
      )}

      </div>
  );
};
