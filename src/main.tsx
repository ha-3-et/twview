import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type WheelEvent,
} from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/standard.css";
import "@fontsource-variable/noto-sans-jp/wght.css";
import Papa from "papaparse";
import { parse as parseTwemoji } from "@twemoji/parser";
import {
  IconArrowsLeftRight,
  IconCalendarTime,
  IconCameraPlus,
  IconDownload,
  IconHeart,
  IconLetterCase,
  IconLink,
  IconLockFilled,
  IconMapPin,
  IconRefresh,
  IconShieldLock,
  IconSortAscending,
  IconSortDescending,
} from "@tabler/icons-react";
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy as CopyIcon,
  Ellipsis,
  ExternalLink,
  FileText,
  FileUp,
  Image,
  Languages,
  Maximize,
  Menu,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Search,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { createId } from "./id";
import { importFile, importText } from "./importers";
import type {
  AudienceType,
  AudienceUser,
  Collection,
  CollectionType,
  EmbeddedPost,
  Media,
  Post,
  PostType,
  Profile,
} from "./types";
import "./styles.css";

type View =
  | "timeline"
  | "collections"
  | "bookmarks"
  | "import"
  | "fetch"
  | "settings"
  | "info";
type Theme = "light" | "dark" | "system";
type LanguageSetting = "auto" | "ja" | "en";
type FontSetting = "noto" | "system";
type AppLanguage = Exclude<LanguageSetting, "auto">;
type SortMode = "newest" | "oldest" | "popular";
type TimelineTab = "posts" | "replies" | "reposts" | "media" | "oldest";
type NavIconName =
  | "home"
  | "bookmark"
  | "layout-grid"
  | "file-import"
  | "cloud-download"
  | "settings"
  | "info-circle";
type SettingsState = {
  theme?: Theme;
  language?: LanguageSetting;
  font?: FontSetting | "twitter" | "inter";
};
type AdvancedSearchFilters = {
  minReplies: string;
  minLikes: string;
  minReposts: string;
  since: string;
  until: string;
  includeReposts: boolean;
};
type ManualPostDraft = {
  text: string;
  postUrl: string;
  createdAt: string;
  type: PostType;
  language: string;
  mediaUrls: string;
  replyCount: string;
  repostCount: string;
  likeCount: string;
  quoteCount: string;
  bookmarkCount: string;
  viewCount: string;
};
type ProfileEditDraft = {
  displayName: string;
  bio: string;
  customAvatarUrl: string;
  headerImageUrl: string;
};
type ProfileMediaEditTarget = "customAvatarUrl" | "headerImageUrl";
type MediaViewerState = { post: Post; collection?: Collection; index: number };

const collectionsKey = "x-archive-collections";
const collectionsDatabaseName = "twview-local-data";
const collectionsObjectStoreName = "app-data";
const bookmarksKey = "x-archive-bookmarks";
const settingsKey = "x-archive-settings";
const timelineTabsKey = "x-archive-timeline-tabs";
const detailStateKey = "x-archive-detail";
const detailUrlParam = "id";
const publicBase = import.meta.env.BASE_URL;
const buttonIconBase = `${publicBase}assets/button/`;
const postIconBase = `${publicBase}assets/post/`;
const profileSortIconBase = `${publicBase}assets/profile/sort/`;
const profileIconBase = `${publicBase}assets/profile/icon/`;
const sidebarCollectionIconBase = `${publicBase}assets/sidebar/collection/icon/`;
const defaultProfileIcon = `${publicBase}assets/profile/icon/default_profile_400x400.png`;
const appLogoPath = `${publicBase}assets/logo/twview_logo.png`;
const searchIncludeRepostsKey = "x-archive-search-include-reposts";
const emptyAdvancedFilters: AdvancedSearchFilters = {
  minReplies: "",
  minLikes: "",
  minReposts: "",
  since: "",
  until: "",
  includeReposts: false,
};
const timelinePageSize = 80;
const largeCollectionPostLimit = 2000;
const storedSourceTextLimit = 1_000_000;
const modalAnimationMs = 150;

const updateDetailUrl = (
  postId: string | null,
  mode: "push" | "replace" = "replace",
  mediaIndex?: number,
  mediaParam: "photo" | "movie" = "photo",
) => {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (postId) url.searchParams.set(detailUrlParam, postId);
  else url.searchParams.delete(detailUrlParam);
  url.searchParams.delete("photo");
  url.searchParams.delete("movie");
  if (mediaIndex !== undefined)
    url.searchParams.set(mediaParam, String(Math.max(0, mediaIndex)));
  window.history[`${mode}State`](
    {},
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
};

const load = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "") as T;
  } catch {
    return fallback;
  }
};
const saveJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
const collectionsWithoutSourceText = (items: Collection[]) =>
  items.map(({ sourceText, originalSourceText, ...collection }) => collection);
const collectionsWithoutRawRows = (
  items: ReturnType<typeof collectionsWithoutSourceText>,
) =>
  items.map((collection) => ({
    ...collection,
    posts: collection.posts.map(({ raw, ...post }) => post),
  }));
const isLargeCollection = (collection: Collection) =>
  collection.posts.length > largeCollectionPostLimit ||
  (collection.sourceText?.length ?? 0) > storedSourceTextLimit ||
  (collection.originalSourceText?.length ?? 0) > storedSourceTextLimit;
const saveCollections = (items: Collection[]) => {
  const hasLargeCollection = items.some(isLargeCollection);
  const withoutSource = collectionsWithoutSourceText(items);
  if (hasLargeCollection) {
    if (saveJson(collectionsKey, collectionsWithoutRawRows(withoutSource)))
      return "compact";
    if (saveJson(collectionsKey, withoutSource)) return "without-source";
    return "failed";
  }
  if (saveJson(collectionsKey, items)) return "full";
  if (saveJson(collectionsKey, withoutSource)) return "without-source";
  if (saveJson(collectionsKey, collectionsWithoutRawRows(withoutSource)))
    return "compact";
  return "failed";
};
const openCollectionsDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = indexedDB.open(collectionsDatabaseName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(collectionsObjectStoreName))
        request.result.createObjectStore(collectionsObjectStoreName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Could not open IndexedDB"));
  });
const loadCollectionsFromDatabase = async (): Promise<Collection[] | null> => {
  const database = await openCollectionsDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database
        .transaction(collectionsObjectStoreName, "readonly")
        .objectStore(collectionsObjectStoreName)
        .get(collectionsKey);
      request.onsuccess = () =>
        resolve(
          Array.isArray(request.result)
            ? (request.result as Collection[])
            : null,
        );
      request.onerror = () =>
        reject(request.error || new Error("Could not load collections"));
    });
  } finally {
    database.close();
  }
};
const saveCollectionsToDatabase = async (items: Collection[]) => {
  const database = await openCollectionsDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(
        collectionsObjectStoreName,
        "readwrite",
      );
      transaction
        .objectStore(collectionsObjectStoreName)
        .put(items, collectionsKey);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error || new Error("Could not save collections"));
      transaction.onabort = () =>
        reject(transaction.error || new Error("Could not save collections"));
    });
    return true;
  } catch {
    return false;
  } finally {
    database.close();
  }
};
const collectionWithoutRawRows = (collection: Collection): Collection => ({
  ...collection,
  posts: collection.posts.map(({ raw, ...post }) => post),
});
const collectionWithStoredSource = (
  collection: Collection,
  sourceText: string,
): Collection => {
  if (
    sourceText.length > storedSourceTextLimit ||
    collection.posts.length > largeCollectionPostLimit ||
    (collection.people?.length || 0) > largeCollectionPostLimit
  )
    return collectionWithoutRawRows(collection);
  return { ...collection, sourceText, originalSourceText: sourceText };
};
const useAnimatedClose = (onClose: () => void) => {
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );
  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    timer.current = window.setTimeout(onClose, modalAnimationMs);
  }, [closing, onClose]);
  return { closing, close };
};
let bodyScrollLockCount = 0;
let savedBodyScrollY = 0;
let savedBodyOverflow = "";
let savedBodyPosition = "";
let savedBodyTop = "";
let savedBodyWidth = "";
let savedHtmlOverscroll = "";
const useBodyScrollLock = (active = true) => {
  useEffect(() => {
    if (!active) return;
    if (bodyScrollLockCount === 0) {
      savedBodyScrollY = window.scrollY;
      savedBodyOverflow = document.body.style.overflow;
      savedBodyPosition = document.body.style.position;
      savedBodyTop = document.body.style.top;
      savedBodyWidth = document.body.style.width;
      savedHtmlOverscroll = document.documentElement.style.overscrollBehavior;
      document.body.style.overflow = "hidden";
      document.body.style.position = "fixed";
      document.body.style.top = `-${savedBodyScrollY}px`;
      document.body.style.width = "100%";
      document.documentElement.style.overscrollBehavior = "none";
    }
    bodyScrollLockCount += 1;
    return () => {
      bodyScrollLockCount = Math.max(0, bodyScrollLockCount - 1);
      if (bodyScrollLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
        document.body.style.position = savedBodyPosition;
        document.body.style.top = savedBodyTop;
        document.body.style.width = savedBodyWidth;
        document.documentElement.style.overscrollBehavior = savedHtmlOverscroll;
        window.scrollTo({ top: savedBodyScrollY, left: 0, behavior: "auto" });
      }
    };
  }, [active]);
};
const useDetailScrollbarHidden = (active = true) => {
  useEffect(() => {
    const root = document.documentElement;
    const previousWidth = root.style.getPropertyValue(
      "--detail-scrollbar-width",
    );
    const scrollbarWidth = Math.max(0, window.innerWidth - root.clientWidth);
    root.style.setProperty("--detail-scrollbar-width", `${scrollbarWidth}px`);
    root.classList.toggle("detail-scrollbar-hidden", active);
    document.body.classList.toggle("detail-scrollbar-hidden", active);
    return () => {
      root.classList.remove("detail-scrollbar-hidden");
      document.body.classList.remove("detail-scrollbar-hidden");
      if (previousWidth)
        root.style.setProperty("--detail-scrollbar-width", previousWidth);
      else root.style.removeProperty("--detail-scrollbar-width");
    };
  }, [active]);
};
const isTimelineTab = (value: unknown): value is TimelineTab =>
  value === "posts" ||
  value === "replies" ||
  value === "reposts" ||
  value === "media";
const savedTimelineTab = (collectionId: string): TimelineTab => {
  const saved = load<Record<string, unknown>>(timelineTabsKey, {});
  return isTimelineTab(saved[collectionId]) ? saved[collectionId] : "posts";
};

const inferRegionalLanguage = (): AppLanguage => {
  const languages = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  const locale = languages.find(Boolean)?.toLowerCase() || "";
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return locale.startsWith("ja") || timeZone === "Asia/Tokyo" ? "ja" : "en";
};
const resolveLanguage = (language: LanguageSetting): AppLanguage =>
  language === "auto" ? inferRegionalLanguage() : language;
const resolveFont = (font?: SettingsState["font"]): FontSetting =>
  font === "system" || font === "twitter" ? "system" : "noto";
const localeOf = (language: AppLanguage) =>
  language === "ja" ? "ja-JP" : "en-US";
const compact = (n: number | undefined, locale: string) =>
  n === undefined
    ? ""
    : Math.abs(n) < 10000
      ? numberText(n, locale)
      : new Intl.NumberFormat(locale, {
          notation: "compact",
          maximumFractionDigits: 1,
        }).format(n);
const compactNonZero = (n: number | undefined, locale: string) =>
  n ? compact(n, locale) : "";
const numberText = (n: number, locale: string) => n.toLocaleString(locale);
const displayPostText = (text: string) => text.replace(/^'(?=[=+\-@])/, "");
const renderEmojiText = (text: string, keyPrefix: string): ReactNode[] => {
  const emojis = parseTwemoji(text, {
    assetType: "svg",
    buildUrl: (codepoints, assetType) =>
      `https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.2/assets/${assetType}/${codepoints}.${assetType}`,
  });
  if (!emojis.length) return [text];
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  emojis.forEach((emoji, index) => {
    const [start, end] = emoji.indices;
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
    nodes.push(
      <img
        className="twemoji"
        src={emoji.url}
        alt={emoji.text}
        loading="lazy"
        decoding="async"
        draggable={false}
        key={`${keyPrefix}-emoji-${index}`}
      />,
    );
    lastIndex = end;
  });
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
};
const renderTextMentions = (text: string, keyPrefix: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  text
    .split(/(@[A-Za-z0-9_]{1,15}|[#\uFF03][^\s#\uFF03]+)/g)
    .forEach((part, index) => {
      if (part.startsWith("@"))
        nodes.push(
          <span className="post-mention" key={`${keyPrefix}-mention-${index}`}>
            {part}
          </span>,
        );
      else if (/^[#\uFF03]/.test(part))
        nodes.push(
          <span className="post-hashtag" key={`${keyPrefix}-hashtag-${index}`}>
            {renderEmojiText(part, `${keyPrefix}-hashtag-${index}`)}
          </span>,
        );
      else nodes.push(...renderEmojiText(part, `${keyPrefix}-text-${index}`));
    });
  return nodes;
};
const renderProfileMentions = (text: string, keyPrefix: string) =>
  displayPostText(text)
    .split(
      /(@[A-Za-z0-9_]{1,15}|https?:\/\/[^\s]+|www\.[^\s]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/gi,
    )
    .map((part, index) =>
      /^(@[A-Za-z0-9_]{1,15}|https?:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,})/i.test(
        part,
      ) ? (
        <span className="post-link" key={`${keyPrefix}-link-${index}`}>
          {part}
        </span>
      ) : (
        part
      ),
    );
const hashtagsNotInText = (text: string, hashtags?: string[]) => {
  const normalizedText = displayPostText(text)
    .replaceAll("＃", "#")
    .toLocaleLowerCase();
  return (hashtags || []).filter((tag) => {
    const value = tag.trim().replace(/^[#\uFF03]/, "");
    return value && !normalizedText.includes(`#${value.toLocaleLowerCase()}`);
  });
};
const cleanUrlMatch = (value: string) => {
  const trailing = /[。．、，.!?）)\]}」』]+$/.exec(value)?.[0] || "";
  return { url: trailing ? value.slice(0, -trailing.length) : value, trailing };
};
const displayUrlText = (value: string) => {
  try {
    const url = new URL(value);
    return `${url.host}${url.pathname}${url.search}`.replace(/\/$/, "");
  } catch {
    return value.replace(/^https?:\/\//, "").replace(/\/$/, "");
  }
};
const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};
const isShortTwitterUrl = (value: string) => /^https?:\/\/t\.co\//i.test(value);
const isPostStatusUrl = (value: string) =>
  /(?:x|twitter)\.com\/[^/?#]+\/status\/\d+/i.test(value);
type RenderPostTextOptions = {
  hideTrailingShortUrls?: boolean;
  hideStatusUrls?: boolean;
};
const stripHiddenPostUrls = (
  value: string,
  expandedUrlCount: number,
  options?: RenderPostTextOptions,
) => {
  if (!options?.hideTrailingShortUrls && !options?.hideStatusUrls) return value;
  const pattern = /https?:\/\/[^\s<>"']+/g;
  const matches = [...value.matchAll(pattern)];
  if (!matches.length) return value;
  let shortUrlIndex = 0;
  const removable = new Set<number>();
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    if (match.index === undefined) continue;
    const { url } = cleanUrlMatch(match[0]);
    if (isShortTwitterUrl(url)) {
      if (options.hideTrailingShortUrls && shortUrlIndex >= expandedUrlCount) {
        removable.add(i);
      }
      shortUrlIndex += 1;
    } else if (options.hideStatusUrls && isPostStatusUrl(url)) {
      removable.add(i);
    }
  }
  let end = value.length;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const match = matches[i];
    if (match.index === undefined) continue;
    const matchEnd = match.index + match[0].length;
    if (value.slice(matchEnd, end).trim() !== "") break;
    if (!removable.has(i)) break;
    end = match.index;
  }
  if (end === value.length) return value;
  return value.slice(0, end).replace(/\s+$/, "");
};
const renderPostText = (
  text: string,
  urls?: string[],
  options?: RenderPostTextOptions,
) => {
  const expandedUrls = (urls || [])
    .map((url) => url.trim())
    .filter((url) => url && !isPostStatusUrl(url));
  const value = stripHiddenPostUrls(
    displayPostText(text),
    expandedUrls.length,
    options,
  );
  const nodes: ReactNode[] = [];
  const pattern = /https?:\/\/[^\s<>"']+/g;
  let lastIndex = 0;
  let urlIndex = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index === undefined) continue;
    if (match.index > lastIndex)
      nodes.push(
        ...renderTextMentions(
          value.slice(lastIndex, match.index),
          `text-${lastIndex}`,
        ),
      );
    const { url: matchedUrl, trailing } = cleanUrlMatch(match[0]);
    const isShortUrl = isShortTwitterUrl(matchedUrl);
    const expandedUrl = isShortUrl ? expandedUrls[urlIndex] : "";
    const href = expandedUrl || matchedUrl;
    nodes.push(
      <a
        className="post-link"
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => event.stopPropagation()}
        key={`link-${match.index}`}
      >
        {displayUrlText(href)}
      </a>,
    );
    if (trailing) nodes.push(trailing);
    lastIndex = match.index + match[0].length;
    if (isShortUrl) urlIndex += 1;
  }
  if (lastIndex < value.length)
    nodes.push(
      ...renderTextMentions(value.slice(lastIndex), `text-${lastIndex}`),
    );
  return nodes;
};
const isUnknownAuthorName = (value?: string) => {
  const normalized = value?.trim();
  return (
    !normalized ||
    normalized === "不明なユーザー" ||
    normalized === "Unknown author"
  );
};
const searchQueryKeys = [
  "Search_Query",
  "SearchQuery",
  "search_query",
  "searchQuery",
  "Search Query",
  "Search Keyword",
  "Search Term",
  "Keyword",
  "Keywords",
  "Query",
  "query",
  "検索キーワード",
  "検索語",
  "検索クエリ",
  "検索ワード",
  "キーワード",
];
const storedSearchQuery = (collection: Collection) => {
  if (collection.type === "account") return "";
  const source = collection.originalSourceText || collection.sourceText;
  if (!source) return "";
  const metadata =
    /(?:contains\s+(?:hashtag|keyword|search)?\s*results\s+for|(?:search(?:\s+(?:query|keyword))?|keyword)\s*[:=])\s*[\"']([^\"']+)/i
      .exec(source)?.[1]
      ?.trim();
  if (metadata) return metadata;
  try {
    const parsed = Papa.parse<Record<string, string>>(source, {
      header: true,
      preview: 1,
      skipEmptyLines: true,
    }).data[0];
    return (
      searchQueryKeys.map((key) => parsed?.[key]?.trim()).find(Boolean) || ""
    );
  } catch {
    return "";
  }
};
const collectionDisplayTitle = (collection: Collection) => {
  if (collection.dataKind === "audience") return collection.title;
  if (collection.type === "account" && collection.accountProfile?.displayName)
    return collection.accountProfile.displayName;
  // 検索コレクションは投稿者ではなく、検索時に使った語を名称として扱う。
  if (collection.type === "account") return collection.title;
  return (
    storedSearchQuery(collection) ||
    collection.title ||
    collection.query?.trim() ||
    "検索結果"
  );
};
const collectionItemCount = (collection: Collection) =>
  collection.dataKind === "audience"
    ? collection.people?.length || 0
    : collection.posts.length;
const collectionCountLabel = (
  collection: Collection,
  copy: Copy,
  locale: string,
) =>
  collection.dataKind === "audience"
    ? `${numberText(collectionItemCount(collection), locale)} ${copy.import.audienceUsers}`
    : copy.postCount(collectionItemCount(collection), locale);
const mergeAudienceUsers = (...groups: AudienceUser[][]) => {
  const users = new Map<string, AudienceUser>();
  for (const user of groups.flat()) {
    const key = user.id
      ? `id:${user.id}`
      : `username:${user.username.replace(/^@/, "").toLocaleLowerCase()}`;
    const previous = users.get(key);
    users.set(
      key,
      previous
        ? ({
            ...previous,
            ...Object.fromEntries(
              Object.entries(user).filter(
                ([, value]) => value !== undefined && value !== "",
              ),
            ),
          } as AudienceUser)
        : user,
    );
  }
  return [...users.values()];
};
type AudienceImageCandidate = {
  url: string;
  capturedAt: number;
  order: number;
};
const audienceImageCandidates = (
  user: AudienceUser,
  fallbackTimestamp: number,
): AudienceImageCandidate[] =>
  [
    ...(user.profileImageUrl
      ? [
          {
            url: user.profileImageUrl,
            capturedAt: user.profileImageUrlCapturedAt ?? fallbackTimestamp,
          },
        ]
      : []),
    ...(user.profileImageUrlFallbacks || [])
      .map((candidate) =>
        typeof candidate === "string"
          ? { url: candidate, capturedAt: fallbackTimestamp }
          : candidate,
      )
      .filter((candidate) => !!candidate.url),
  ].map((candidate, order) => ({ ...candidate, order }));
const withAudienceImageTimestamp = (users: AudienceUser[], timestamp: number) =>
  users.map((user) => {
    const candidates = audienceImageCandidates(user, timestamp);
    return {
      ...user,
      ...(user.profileImageUrl && user.profileImageUrlCapturedAt === undefined
        ? { profileImageUrlCapturedAt: timestamp }
        : {}),
      ...(user.profileImageUrlFallbacks?.length
        ? {
            profileImageUrlFallbacks: candidates
              .slice(user.profileImageUrl ? 1 : 0)
              .map(({ url, capturedAt }) => ({ url, capturedAt })),
          }
        : {}),
    };
  });
const audienceSnapshotWithLatestAvatars = (
  snapshot: AudienceUser[],
  snapshotTimestamp: number,
  ...history: AudienceUser[][]
) => {
  const urlsByIdentity = new Map<string, AudienceImageCandidate[]>();
  let order = 0;
  for (const user of history.flat()) {
    const keys = [
      user.id ? `id:${user.id}` : "",
      `username:${user.username.replace(/^@/, "").toLocaleLowerCase()}`,
    ].filter(Boolean);
    const candidates = audienceImageCandidates(user, 0).map((candidate) => ({
      ...candidate,
      order: order++,
    }));
    for (const key of keys)
      urlsByIdentity.set(key, [
        ...(urlsByIdentity.get(key) || []),
        ...candidates,
      ]);
  }
  return snapshot.map((user) => {
    const identityKeys = [
      `username:${user.username.replace(/^@/, "").toLocaleLowerCase()}`,
      user.id ? `id:${user.id}` : "",
    ].filter(Boolean);
    const historicalCandidates = identityKeys.flatMap(
      (key) => urlsByIdentity.get(key) || [],
    );
    const currentCandidates = audienceImageCandidates(
      user,
      snapshotTimestamp,
    ).map((candidate) => ({ ...candidate, order: order++ }));
    const candidates = [...currentCandidates, ...historicalCandidates].sort(
      (a, b) => b.capturedAt - a.capturedAt || b.order - a.order,
    );
    const seenUrls = new Set<string>();
    const uniqueCandidates = candidates
      .filter((candidate) => {
        if (seenUrls.has(candidate.url)) return false;
        seenUrls.add(candidate.url);
        return true;
      })
      .slice(0, 6);
    return uniqueCandidates.length
      ? {
          ...user,
          profileImageUrl: uniqueCandidates[0].url,
          profileImageUrlCapturedAt: uniqueCandidates[0].capturedAt,
          profileImageUrlFallbacks: uniqueCandidates
            .slice(1)
            .map(({ url, capturedAt }) => ({ url, capturedAt })),
        }
      : user;
  });
};
const importFileTimestampFromName = (filename: string) => {
  const timestamps = [
    ...filename.matchAll(
      /(?:exported[_-])?(\d{4}-\d{2}-\d{2})-at-(\d{2})-(\d{2})-(\d{2})/gi,
    ),
  ]
    .map((match) =>
      Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}`),
    )
    .filter(Number.isFinite);
  return timestamps.length ? Math.max(...timestamps) : undefined;
};
const importFileTimestamp = (file: File) =>
  importFileTimestampFromName(file.name) ?? (file.lastModified || 0);
const displayAuthorName = (
  post: Pick<Post, "authorName" | "username">,
  copy: { unknownAuthor: string },
  fallbackDisplayName?: string,
  fallbackUsername?: string,
) => {
  const authorName = post.authorName?.trim();
  const username = post.username || fallbackUsername;
  return !isUnknownAuthorName(authorName)
    ? authorName
    : fallbackDisplayName || username || copy.unknownAuthor;
};
const sameHandle = (a?: string, b?: string) => {
  const normalize = (value?: string) =>
    value?.trim().replace(/^@/, "").toLowerCase() || "";
  return !!normalize(a) && normalize(a) === normalize(b);
};
const relatedPostAvatarUrl = (
  parent: EmbeddedPost | undefined,
  post: Post,
  avatarUrl?: string,
  fallbackUsername?: string,
  effectiveAvatarUrl?: string,
  effectiveUsername?: string,
) => {
  if (!parent) return undefined;
  if (parent.authorAvatarUrl) return parent.authorAvatarUrl;
  if (
    effectiveAvatarUrl &&
    effectiveUsername &&
    sameHandle(parent.username, effectiveUsername)
  )
    return effectiveAvatarUrl;
  if (
    avatarUrl &&
    (sameHandle(parent.username, post.username) ||
      sameHandle(parent.username, fallbackUsername))
  )
    return avatarUrl;
  return undefined;
};
const replyTargetUsername = (post: Post) => {
  if (post.repliedPost) return "";
  const explicit =
    post.replyToUsername?.trim() ||
    post.raw?.["返信先ユーザー名"]?.trim() ||
    "";
  if (explicit) return explicit.replace(/^@/, "");
  return post.type === "reply"
    ? /^@([A-Za-z0-9_]{1,15})\b/.exec(displayPostText(post.text))?.[1] || ""
    : "";
};
type RepostDisplay = {
  reposterName: string;
  originalAuthorName: string;
  originalUsername: string;
  originalAvatarUrl?: string;
  originalText: string;
  originalCreatedAt: string;
  media?: Media[];
  urls?: string[];
  replyCount?: number;
  repostCount?: number;
  likeCount?: number;
  viewCount?: number;
};
type ParsedRawRetweet = {
  authorName?: string;
  username?: string;
  avatarUrl?: string;
  text?: string;
  createdAt?: string;
  media?: Media[];
  urls?: string[];
  replyCount?: number;
  repostCount?: number;
  likeCount?: number;
  viewCount?: number;
};
const parseRawRetweetMedia = (rawMedia: unknown): Media[] | undefined => {
  if (!rawMedia || typeof rawMedia !== "object") return undefined;
  const m = rawMedia as Record<string, unknown>;
  const out: Media[] = [];
  for (const [key, type] of [
    ["photos", "image"],
    ["videos", "video"],
    ["animated", "gif"],
  ] as const) {
    const arr = m[key];
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const url =
        (typeof obj.url === "string" && obj.url.trim()) ||
        (typeof obj.previewUrl === "string" && obj.previewUrl.trim()) ||
        (typeof obj.preview_url === "string" && obj.preview_url.trim()) ||
        "";
      if (!url) continue;
      const posterUrl =
        (typeof obj.thumbnailUrl === "string" && obj.thumbnailUrl.trim()) ||
        (typeof obj.thumbnail_url === "string" && obj.thumbnail_url.trim()) ||
        undefined;
      const altText =
        (typeof obj.altText === "string" && obj.altText.trim()) ||
        (typeof obj.alt_text === "string" && obj.alt_text.trim()) ||
        undefined;
      out.push({
        url,
        type,
        ...(posterUrl ? { posterUrl } : {}),
        ...(altText ? { altText } : {}),
      });
    }
  }
  return out.length ? out : undefined;
};
const parseRawRetweetUrls = (rawLinks: unknown): string[] | undefined => {
  if (!Array.isArray(rawLinks)) return undefined;
  const urls = rawLinks.flatMap((item) => {
    if (typeof item === "string") return item.trim() ? [item.trim()] : [];
    if (!item || typeof item !== "object") return [];
    const obj = item as Record<string, unknown>;
    const url =
      (typeof obj.expandedUrl === "string" && obj.expandedUrl.trim()) ||
      (typeof obj.url === "string" && obj.url.trim()) ||
      "";
    return url ? [url] : [];
  });
  return urls.length ? urls : undefined;
};
const rawRetweetedCache = new WeakMap<Post, ParsedRawRetweet | null>();
const parseRawRetweetedTweet = (post: Post): ParsedRawRetweet | undefined => {
  if (rawRetweetedCache.has(post))
    return rawRetweetedCache.get(post) || undefined;
  const rawRecord = post.raw as Record<string, unknown> | undefined;
  const rawValue =
    rawRecord?.retweetedTweet ??
    rawRecord?.retweeted_tweet ??
    rawRecord?.retweeted_status;
  if (!rawValue || rawValue === "null" || rawValue === "undefined") {
    rawRetweetedCache.set(post, null);
    return undefined;
  }
  try {
    const parsed = (
      typeof rawValue === "string" ? JSON.parse(rawValue) : rawValue
    ) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      rawRetweetedCache.set(post, null);
      return undefined;
    }
    const user = (
      parsed.user && typeof parsed.user === "object" ? parsed.user : {}
    ) as Record<string, unknown>;
    const metrics = (
      parsed.public_metrics && typeof parsed.public_metrics === "object"
        ? parsed.public_metrics
        : {}
    ) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const num = (v: unknown) => {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "string" && v.trim() && Number.isFinite(Number(v)))
        return Number(v);
      return undefined;
    };
    const result: ParsedRawRetweet = {
      authorName: str(user.displayname) || str(user.name) || undefined,
      username: str(user.username).replace(/^@/, "") || undefined,
      avatarUrl:
        str(user.profileImageUrl) || str(user.profile_image_url) || undefined,
      text: str(parsed.rawContent) || str(parsed.text) || undefined,
      createdAt: str(parsed.date) || str(parsed.created_at) || undefined,
      media: parseRawRetweetMedia(parsed.media),
      urls: parseRawRetweetUrls(parsed.links),
      replyCount:
        num(parsed.replyCount) ??
        num(parsed.reply_count) ??
        num(metrics.reply_count),
      repostCount:
        num(parsed.retweetCount) ??
        num(parsed.retweet_count) ??
        num(metrics.retweet_count),
      likeCount:
        num(parsed.likeCount) ??
        num(parsed.favorite_count) ??
        num(parsed.like_count) ??
        num(metrics.like_count),
      viewCount:
        num(parsed.viewCount) ??
        num(parsed.impression_count) ??
        num(metrics.impression_count),
    };
    rawRetweetedCache.set(post, result);
    return result;
  } catch {
    rawRetweetedCache.set(post, null);
    return undefined;
  }
};
const collectionUserInfoCache = new WeakMap<
  Collection,
  Map<string, { name?: string; avatarUrl?: string }>
>();
const getCollectionUserInfoMap = (collection: Collection) => {
  const cached = collectionUserInfoCache.get(collection);
  if (cached) return cached;
  const map = new Map<string, { name?: string; avatarUrl?: string }>();
  for (const item of collection.posts) {
    if (item.type === "repost") continue;
    const key = item.username?.trim().replace(/^@/, "").toLowerCase();
    if (!key) continue;
    const prev = map.get(key);
    const name =
      prev?.name ||
      (!isUnknownAuthorName(item.authorName)
        ? item.authorName?.trim()
        : undefined);
    const avatarUrl =
      prev?.avatarUrl || item.authorAvatarUrl?.trim() || undefined;
    if (name || avatarUrl) map.set(key, { name, avatarUrl });
  }
  const audiences = [
    collection.people,
    collection.audiences?.followers,
    collection.audiences?.following,
    collection.audiences?.verified_followers,
  ];
  for (const list of audiences) {
    if (!list) continue;
    for (const user of list) {
      const key = user.username?.trim().replace(/^@/, "").toLowerCase();
      if (!key) continue;
      const prev = map.get(key);
      const name = prev?.name || user.name?.trim() || undefined;
      const avatarUrl =
        prev?.avatarUrl || user.profileImageUrl?.trim() || undefined;
      if (name || avatarUrl) map.set(key, { name, avatarUrl });
    }
  }
  collectionUserInfoCache.set(collection, map);
  return map;
};
const findUserInfoByHandle = (
  collection: Collection | undefined,
  targetHandle: string,
): { name?: string; avatarUrl?: string } => {
  if (!collection || !targetHandle) return {};
  const key = targetHandle.trim().replace(/^@/, "").toLowerCase();
  if (!key) return {};
  return getCollectionUserInfoMap(collection).get(key) || {};
};
const resolveRepostDisplay = (
  post: Post,
  collection: Collection | undefined,
  copy: { unknownAuthor: string },
  fallbackDisplayName?: string,
  fallbackUsername?: string,
): RepostDisplay | undefined => {
  const rtMatch = /^\s*RT\s+@([A-Za-z0-9_]{1,15})\s*:\s*([\s\S]*)$/i.exec(
    post.text || "",
  );
  const embeddedRt = post.repostedPost;
  const rawRt = embeddedRt ? undefined : parseRawRetweetedTweet(post);
  if (post.type !== "repost" && !rtMatch && !embeddedRt && !rawRt)
    return undefined;
  const reposterName =
    displayAuthorName(post, copy, fallbackDisplayName, fallbackUsername) || "";
  const originalUsername = (
    embeddedRt?.username ||
    rawRt?.username ||
    rtMatch?.[1] ||
    ""
  ).replace(/^@/, "");
  const fallbackUser = findUserInfoByHandle(collection, originalUsername);
  const originalAuthorName =
    embeddedRt?.authorName ||
    rawRt?.authorName ||
    fallbackUser.name ||
    originalUsername ||
    copy.unknownAuthor;
  const rawAvatar =
    embeddedRt?.authorAvatarUrl || rawRt?.avatarUrl || fallbackUser.avatarUrl;
  const originalAvatarUrl =
    rawAvatar && !/default_profile|defaultProfileIcon/i.test(rawAvatar)
      ? rawAvatar
      : undefined;
  const originalText =
    embeddedRt?.text || rawRt?.text || (rtMatch ? rtMatch[2] : post.text);
  const originalCreatedAt =
    embeddedRt?.createdAt || rawRt?.createdAt || post.createdAt;
  const rtMedia = embeddedRt?.media?.length
    ? embeddedRt.media
    : rawRt?.media?.length
      ? rawRt.media
      : post.media;
  const rtUrls = embeddedRt?.urls?.length
    ? embeddedRt.urls
    : rawRt?.urls?.length
      ? rawRt.urls
      : post.urls;
  return {
    reposterName,
    originalAuthorName,
    originalUsername,
    originalAvatarUrl,
    originalText,
    originalCreatedAt,
    media: rtMedia,
    urls: rtUrls,
    replyCount: embeddedRt?.replyCount ?? rawRt?.replyCount ?? post.replyCount,
    repostCount:
      embeddedRt?.repostCount ?? rawRt?.repostCount ?? post.repostCount,
    likeCount: embeddedRt?.likeCount ?? rawRt?.likeCount ?? post.likeCount,
    viewCount: embeddedRt?.viewCount ?? rawRt?.viewCount ?? post.viewCount,
  };
};
const sortableDateText = (date: string) => {
  const raw = date.trim();
  if (!raw) return "";
  const jp =
    /^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      raw,
    );
  if (jp)
    return `${jp[1]}-${jp[2].padStart(2, "0")}-${jp[3].padStart(2, "0")}T${(jp[4] || "00").padStart(2, "0")}:${jp[5] || "00"}:${jp[6] || "00"}`;
  const slash =
    /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      raw,
    );
  if (slash)
    return `${slash[1]}-${slash[2].padStart(2, "0")}-${slash[3].padStart(2, "0")}T${(slash[4] || "00").padStart(2, "0")}:${slash[5] || "00"}:${slash[6] || "00"}`;
  return raw;
};
const dateTimestampCache = new Map<string, number>();
const dateTimestamp = (date: string) => {
  const cached = dateTimestampCache.get(date);
  if (cached !== undefined) return cached;
  const parsed = Date.parse(sortableDateText(date));
  const value = Number.isNaN(parsed) ? 0 : parsed;
  if (dateTimestampCache.size > 100000) dateTimestampCache.clear();
  dateTimestampCache.set(date, value);
  return value;
};
const trendingScore = (post: Post) => {
  const created = dateTimestamp(post.createdAt);
  const daysOld = created ? Math.max(0, (Date.now() - created) / 86400000) : 30;
  return (
    (post.likeCount ?? 0) +
    (post.repostCount ?? 0) * 3 +
    (post.quoteCount ?? 0) * 4 +
    (post.replyCount ?? 0) * 2 +
    Math.log10((post.viewCount ?? 0) + 1) * 8 +
    Math.max(0, 30 - daysOld) * 2
  );
};
const popularScore = (post: Post) =>
  (post.likeCount ?? 0) +
  (post.repostCount ?? 0) * 3 +
  (post.quoteCount ?? 0) * 4 +
  (post.replyCount ?? 0) * 2 +
  Math.log10((post.viewCount ?? 0) + 1) * 8;
const dateText = (date: string, locale: string) => {
  if (!date) return "";
  const d = new Date(sortableDateText(date));
  if (Number.isNaN(+d)) return date.replace("T", " ");
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    const elapsed = Math.max(0, now.getTime() - d.getTime());
    const seconds = Math.max(1, Math.floor(elapsed / 1000));
    const japanese = locale.toLowerCase().startsWith("ja");
    if (seconds < 60) return japanese ? `${seconds}秒` : `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return japanese ? `${minutes}分` : `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    return japanese ? `${hours}時間` : `${hours}h`;
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(
    locale,
    sameYear
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" },
  ).format(d);
};
const detailTimeText = (date: string, locale: string) => {
  if (!date) return "";
  const d = new Date(sortableDateText(date));
  return Number.isNaN(+d)
    ? date.replace("T", " ").split(/\s+/).at(-1) || date
    : new Intl.DateTimeFormat(locale, {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(d);
};
const absoluteDateText = (date: string, locale: string) => {
  if (!date) return "";
  const d = new Date(sortableDateText(date));
  if (Number.isNaN(+d)) return date.replace("T", " ");
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(
    locale,
    sameYear
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" },
  ).format(d);
};
const detailDateTimeText = (date: string, locale: string) =>
  [detailTimeText(date, locale), absoluteDateText(date, locale)]
    .filter(Boolean)
    .join(" · ");
const profileJoinedDateText = (date: string, locale: string) => {
  const parsed = new Date(sortableDateText(date));
  if (Number.isNaN(+parsed)) return date;
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(parsed);
};
const profileIconSrc = (src?: string) => src?.trim() || defaultProfileIcon;
const profileAvatarSrc = (
  profile?: { avatarUrl?: string; customAvatarUrl?: string },
  fallback?: string,
) => profile?.customAvatarUrl || fallback || profile?.avatarUrl;
try {
  localStorage.removeItem("x-archive-invalid-avatar-urls");
} catch {
  /* ignore unavailable storage */
}
const postAvatarFallbacksByUrl = new Map<string, string[]>();
const registerPostAvatarFallbacks = (post: Post, primary?: string) => {
  const urls = [
    ...new Set(
      [
        primary,
        post.authorAvatarUrl,
        ...(post.authorAvatarUrlFallbacks || []).map((candidate) =>
          typeof candidate === "string" ? candidate : candidate.url,
        ),
      ]
        .map((url) => url?.trim())
        .filter((url): url is string => !!url),
    ),
  ];
  urls.forEach((url, index) => {
    postAvatarFallbacksByUrl.set(url, urls.slice(index + 1, index + 6));
  });
};
const profileAvatarUrlCandidates = (
  profile: Profile | undefined,
  primary?: string,
) =>
  [
    primary,
    profile?.avatarUrl,
    ...(profile?.avatarUrlFallbacks || []).map((candidate) =>
      typeof candidate === "string" ? candidate : candidate.url,
    ),
  ]
    .map((url) => url?.trim())
    .filter(
      (url, index, urls): url is string => !!url && urls.indexOf(url) === index,
    );
const collectionAvatarCandidates = (collection: Collection) => {
  if (collection.type !== "account") return [];
  const profile = collection.accountProfile;
  const username =
    profile?.username ||
    collection.posts.find((post) => post.username)?.username;
  const postUrls = [...collection.posts]
    .filter((post) => sameHandle(post.username, username))
    .sort(
      (a, b) =>
        (b.authorAvatarUrlCapturedAt || 0) - (a.authorAvatarUrlCapturedAt || 0),
    )
    .flatMap((post) => [
      post.authorAvatarUrl,
      ...(post.authorAvatarUrlFallbacks || []).map((candidate) =>
        typeof candidate === "string" ? candidate : candidate.url,
      ),
    ]);
  return [
    ...new Set([
      ...profileAvatarUrlCandidates(profile, profileAvatarSrc(profile)),
      ...postUrls
        .map((url) => url?.trim())
        .filter((url): url is string => !!url),
    ]),
  ];
};
const collectionAvatarSrc = (collection: Collection) =>
  collectionAvatarCandidates(collection)[0];
const useCollectionAvatarFallback = (
  image: HTMLImageElement,
  collection: Collection,
) => {
  const urls = collectionAvatarCandidates(collection);
  const nextIndex = Number(image.dataset.avatarFallbackIndex || "0") + 1;
  if (nextIndex < urls.length) {
    image.dataset.avatarFallbackIndex = String(nextIndex);
    image.src = urls[nextIndex];
    return;
  }
  useDefaultProfileIcon(image);
};
const useProfileAvatarFallback = (
  image: HTMLImageElement,
  profile: Profile | undefined,
  primary?: string,
) => {
  const urls = profileAvatarUrlCandidates(profile, primary);
  const nextIndex = Number(image.dataset.avatarFallbackIndex || "0") + 1;
  if (nextIndex < urls.length) {
    image.dataset.avatarFallbackIndex = String(nextIndex);
    image.src = urls[nextIndex];
    return;
  }
  useDefaultProfileIcon(image);
};
const postAvatarSrc = (
  profile: Profile | undefined,
  post: Post,
  fallbackUsername?: string,
) => {
  const preferred = sameHandle(
    post.username || fallbackUsername,
    profile?.username,
  )
    ? profileAvatarSrc(profile) || post.authorAvatarUrl
    : profileAvatarSrc(profile, post.authorAvatarUrl);
  const candidates = [
    preferred,
    post.authorAvatarUrl,
    ...(post.authorAvatarUrlFallbacks || []).map((candidate) =>
      typeof candidate === "string" ? candidate : candidate.url,
    ),
  ]
    .map((url) => url?.trim())
    .filter(
      (url, index, urls): url is string => !!url && urls.indexOf(url) === index,
    );
  return candidates[0];
};
const useDefaultProfileIcon = (image: HTMLImageElement) => {
  const failedUrl = image.currentSrc || image.src;
  const fallbacks =
    postAvatarFallbacksByUrl.get(failedUrl) ||
    postAvatarFallbacksByUrl.get(image.src) ||
    [];
  const next = fallbacks.find((url) => url !== failedUrl && url !== image.src);
  if (next) {
    image.src = next;
    return;
  }
  if (!image.src.endsWith(defaultProfileIcon)) image.src = defaultProfileIcon;
};
const useAudienceProfileIcon = (
  image: HTMLImageElement,
  user: AudienceUser,
) => {
  const urls = [
    ...new Set(
      audienceImageCandidates(user, 0)
        .sort((a, b) => b.capturedAt - a.capturedAt)
        .map((candidate) => candidate.url),
    ),
  ];
  const nextIndex = Number(image.dataset.avatarFallbackIndex || "0") + 1;
  if (nextIndex < urls.length) {
    image.dataset.avatarFallbackIndex = String(nextIndex);
    image.src = urls[nextIndex];
    return;
  }
  useDefaultProfileIcon(image);
};
type ParsedSearchQuery = {
  includeGroups: string[][];
  excludeTerms: string[];
  minReplies?: number;
  minLikes?: number;
  minRetweets?: number;
  mediaFilter?: "images" | "videos";
};
const normalizeSearchText = (value: string) =>
  value
    .normalize("NFKC")
    .replace(/[\u30a1-\u30f6]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0x60),
    )
    .toLocaleLowerCase();
const normalizeSearchCommands = (query: string) =>
  normalizeSearchText(query).replace(
    /\bmin_(retweets|reposts|faves|likes|replies):\s*([0-9][\d,]*)/g,
    (_match, kind: string, value: string) =>
      `min_${kind}:${value.replace(/,/g, "")}`,
  );
const tokenizeSearchQuery = (query: string) =>
  normalizeSearchCommands(query)
    .replace(/(\S)-"/g, '$1 -"')
    .match(/-?"[^"]+"|\S+/g) ?? [];
const stripSearchTokenQuotes = (token: string) =>
  normalizeSearchText(token.replace(/^"|"$/g, "").trim());
const parsedSearchCache = new Map<string, ParsedSearchQuery>();
const parseSearchQuery = (query: string): ParsedSearchQuery => {
  const cached = parsedSearchCache.get(query);
  if (cached) return cached;
  const parsed: ParsedSearchQuery = { includeGroups: [], excludeTerms: [] };
  let currentGroup: string[] = [];
  const pushGroup = () => {
    if (currentGroup.length) parsed.includeGroups.push(currentGroup);
    currentGroup = [];
  };
  for (const rawToken of tokenizeSearchQuery(query)) {
    const token = rawToken.trim();
    if (!token) continue;
    if (/^OR$/i.test(token)) {
      pushGroup();
      continue;
    }
    const minMatch = token.match(
      /^min_(retweets|reposts|faves|likes|replies):(\d+)$/i,
    );
    if (minMatch) {
      const value = Number(minMatch[2]);
      if (["retweets", "reposts"].includes(minMatch[1].toLowerCase()))
        parsed.minRetweets = value;
      if (["faves", "likes"].includes(minMatch[1].toLowerCase()))
        parsed.minLikes = value;
      if (minMatch[1].toLowerCase() === "replies") parsed.minReplies = value;
      continue;
    }
    const mediaMatch = token.match(/^f?ilter:(images|videos)$/i);
    if (mediaMatch) {
      parsed.mediaFilter = mediaMatch[1].toLowerCase() as "images" | "videos";
      continue;
    }
    if (token.startsWith("-")) {
      const term = stripSearchTokenQuotes(token.slice(1));
      if (term) parsed.excludeTerms.push(term);
      continue;
    }
    const term = stripSearchTokenQuotes(token);
    if (term) currentGroup.push(term);
  }
  pushGroup();
  parsedSearchCache.set(query, parsed);
  if (parsedSearchCache.size > 100) {
    const firstKey = parsedSearchCache.keys().next().value;
    if (firstKey !== undefined) parsedSearchCache.delete(firstKey);
  }
  return parsed;
};
const matchesParsedSearch = (haystack: string, parsed: ParsedSearchQuery) => {
  if (parsed.excludeTerms.some((term) => haystack.includes(term))) return false;
  if (!parsed.includeGroups.length) return true;
  return parsed.includeGroups.some((group) =>
    group.every((term) => haystack.includes(term)),
  );
};
const postSearchText = (
  post: Post,
  collectionType: CollectionType,
  extra = "",
) =>
  collectionType === "account"
    ? post.text
    : `${post.text} ${post.authorName} ${post.username} ${extra}`;
const normalizedMediaUrl = (value?: string) =>
  (value || "")
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/&amp;/gi, "&")
    .replace(/\\([_()*[\]{}])/g, "$1");
const isImageMedia = (media: { type?: string; url: string }) => {
  const type = (media.type || "").toLocaleLowerCase();
  const url = normalizedMediaUrl(media.url);
  return (
    /\.(avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(url) ||
    type.includes("image") ||
    type.includes("photo")
  );
};
const isVideoMedia = (media: { type?: string; url: string }) => {
  const type = (media.type || "").toLocaleLowerCase();
  const url = normalizedMediaUrl(media.url);
  if (/\.(avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(url)) return false;
  return (
    type.includes("video") ||
    type.includes("動画") ||
    /\.(m3u8|mov|mp4|webm)(?:[?#].*)?$/i.test(url)
  );
};
const isVideoPosterImage = (media: Media) =>
  isImageMedia(media) &&
  /(?:video_thumb|amplify_video_thumb|tweet_video_thumb)\//i.test(media.url);
const normalizedMediaItem = (media: Media): Media => ({
  ...media,
  url: normalizedMediaUrl(media.url),
  posterUrl: normalizedMediaUrl(media.posterUrl) || undefined,
});
const displayMediaItems = (media: Media[]) => {
  const normalized = media.map(normalizedMediaItem).filter((item) => item.url);
  const posters = normalized.filter(isVideoPosterImage);
  let posterIndex = 0;
  return normalized
    .filter((item) => !isVideoPosterImage(item))
    .map((item) =>
      isVideoMedia(item) && !item.posterUrl && posters[posterIndex]
        ? { ...item, posterUrl: posters[posterIndex++]!.url }
        : item,
    );
};
const matchesParsedSearchCommands = (post: Post, parsed: ParsedSearchQuery) => {
  if (
    parsed.minReplies !== undefined &&
    (post.replyCount ?? 0) < parsed.minReplies
  )
    return false;
  if (parsed.minLikes !== undefined && (post.likeCount ?? 0) < parsed.minLikes)
    return false;
  if (
    parsed.minRetweets !== undefined &&
    (post.repostCount ?? 0) < parsed.minRetweets
  )
    return false;
  if (parsed.mediaFilter === "images" && !post.media?.some(isImageMedia))
    return false;
  if (parsed.mediaFilter === "videos" && !post.media?.some(isVideoMedia))
    return false;
  return true;
};
const postCanonicalUrl = (post: Post, fallbackUsername?: string) => {
  if (post.postUrl) return post.postUrl;
  const id = post.id?.trim();
  const username = (post.username || fallbackUsername || "")
    .trim()
    .replace(/^@/, "");
  return id && /^\d{5,}$/.test(id) && /^[A-Za-z0-9_]{1,15}$/.test(username)
    ? `https://twitter.com/${username}/status/${id}`
    : "";
};
const writeClipboard = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  }
};
const minNumber = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};
const matchesAdvancedSearch = (post: Post, filters: AdvancedSearchFilters) => {
  const minReplies = minNumber(filters.minReplies);
  const minLikes = minNumber(filters.minLikes);
  const minReposts = minNumber(filters.minReposts);
  if (minReplies !== undefined && (post.replyCount ?? 0) < minReplies)
    return false;
  if (minLikes !== undefined && (post.likeCount ?? 0) < minLikes) return false;
  if (minReposts !== undefined && (post.repostCount ?? 0) < minReposts)
    return false;
  if (!filters.since && !filters.until) return true;
  const created = new Date(post.createdAt);
  if (Number.isNaN(+created)) return false;
  if (filters.since) {
    const since = new Date(`${filters.since}T00:00:00`);
    if (!Number.isNaN(+since) && created < since) return false;
  }
  if (filters.until) {
    const until = new Date(`${filters.until}T23:59:59.999`);
    if (!Number.isNaN(+until) && created > until) return false;
  }
  return true;
};
const hasAdvancedSearchFilters = (filters: AdvancedSearchFilters) =>
  Boolean(
    filters.minReplies.trim() ||
    filters.minLikes.trim() ||
    filters.minReposts.trim() ||
    filters.since.trim() ||
    filters.until.trim(),
  );
const toLocalDateTimeInputValue = (date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const csvDateText = (date: string) => {
  if (!date) return "";
  const d = new Date(sortableDateText(date));
  if (Number.isNaN(+d)) return date.replace("T", " ");
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const csvCell = (value: unknown) => {
  const text = value === undefined || value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const normalizeHandle = (value?: string) =>
  value ? `@${value.trim().replace(/^@/, "")}` : "";
const splitList = (value: string) =>
  value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
const numericDraftValue = (value: string) => {
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) && value.trim() !== "" ? parsed : undefined;
};
const idFromPostUrl = (url: string) =>
  /(?:x|twitter)\.com\/([^/?#]+)\/status\/(\d+)/i.exec(url.trim());
const normalizedPostUrl = (url?: string) =>
  (url || "")
    .trim()
    .replace(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com/i, "https://x.com")
    .replace(/\/$/, "")
    .toLowerCase();
const postImportMergeKey = (post: Post) => {
  const urlId = /\/status\/(\d+)/i.exec(post.postUrl || "")?.[1];
  const postId = urlId || (/^\d+$/.test(post.id) ? post.id : "");
  if (postId) return `id:${postId}`;
  if (post.postUrl) return `url:${normalizedPostUrl(post.postUrl)}`;
  return `content:${post.createdAt}|${normalizeHandle(post.username)}|${post.text.trim()}`.toLocaleLowerCase();
};
type ImportMergeError =
  | "mixedTypesError"
  | "accountIdentityMissing"
  | "accountMismatch"
  | "keywordIdentityMissing"
  | "keywordMismatch"
  | "audienceTypeMissing"
  | "audienceTypeMismatch"
  | "audienceOwnerMissing"
  | "audienceOwnerMismatch";
const collectionAccountUserIds = (collection: Collection) => [
  ...new Set(
    collection.posts
      .map((post) => post.authorId?.trim())
      .filter((value): value is string => !!value),
  ),
];
const sharedAccountUserIds = (collections: Collection[]) => {
  if (!collections.length) return [];
  const firstIds = collectionAccountUserIds(collections[0]);
  return firstIds.filter((id) =>
    collections
      .slice(1)
      .every((collection) => collectionAccountUserIds(collection).includes(id)),
  );
};
const collectionAccountHandles = (collection: Collection) => [
  ...new Set(
    [
      collection.accountProfile?.username
        ?.trim()
        .replace(/^@/, "")
        .toLocaleLowerCase() || "",
      /^@?[a-z0-9_.]{1,30}$/i.test(collection.query?.trim() || "")
        ? collection.query.trim().replace(/^@/, "").toLocaleLowerCase()
        : "",
      ...collection.posts.map(
        (post) =>
          post.username?.trim().replace(/^@/, "").toLocaleLowerCase() || "",
      ),
    ].filter(Boolean),
  ),
];
const accountsMatchForMerge = (collections: Collection[]) => {
  const userIds = collections.map(collectionAccountUserIds);
  const nonEmptyIdSets = userIds.filter((ids) => ids.length > 0);
  const hasSharedId =
    nonEmptyIdSets.length > 0 &&
    nonEmptyIdSets[0].some((id) =>
      nonEmptyIdSets.every((ids) => ids.includes(id)),
    );
  if (hasSharedId) return true;
  if (userIds.every((ids) => ids.length > 0)) return false;
  const handles = collections.map(collectionAccountHandles);
  if (handles.some((values) => !values.length)) return false;
  return handles
    .slice(1)
    .every((values) => values.some((value) => handles[0].includes(value)));
};
const collectionKeywordIdentity = (collection: Collection) => {
  const query = (collection.query || "")
    .trim()
    .normalize("NFKC")
    .toLocaleLowerCase();
  return /^(?:検索結果|search results?)$/.test(query) ? "" : query;
};
const importMergeError = (
  collections: Collection[],
): ImportMergeError | null => {
  if (collections.length < 2) return null;
  const dataKinds = new Set(
    collections.map((collection) =>
      collection.dataKind === "audience" ? "audience" : "posts",
    ),
  );
  if (dataKinds.size > 1) return "mixedTypesError";
  if (collections[0].dataKind === "audience") {
    const audienceTypes = collections.map(
      (collection) => collection.audienceType || "",
    );
    if (audienceTypes.some((type) => !type)) return "audienceTypeMissing";
    if (new Set(audienceTypes).size > 1) return "audienceTypeMismatch";
    const owners = collections.map(
      (collection) =>
        collection.audienceOwner
          ?.trim()
          .replace(/^@/, "")
          .toLocaleLowerCase() || "",
    );
    if (owners.some((owner) => !owner)) return "audienceOwnerMissing";
    return new Set(owners).size > 1 ? "audienceOwnerMismatch" : null;
  }
  const types = new Set(collections.map((collection) => collection.type));
  if (types.size > 1) return "mixedTypesError";
  if (collections[0].type === "account") {
    if (
      collections.some(
        (collection) =>
          !collectionAccountHandles(collection).length &&
          !collectionAccountUserIds(collection).length,
      )
    )
      return "accountIdentityMissing";
    return accountsMatchForMerge(collections) ? null : "accountMismatch";
  }
  const identities = collections.map(collectionKeywordIdentity);
  if (identities.some((identity) => !identity)) return "keywordIdentityMissing";
  return new Set(identities).size > 1 ? "keywordMismatch" : null;
};
const collectionPostLookupCache = new WeakMap<
  Collection,
  { byId: Map<string, Post>; byUrl: Map<string, Post> }
>();
const getCollectionPostLookup = (collection: Collection) => {
  const cached = collectionPostLookupCache.get(collection);
  if (cached) return cached;
  const byId = new Map<string, Post>();
  const byUrl = new Map<string, Post>();
  for (const candidate of collection.posts) {
    if (candidate.id && !byId.has(candidate.id))
      byId.set(candidate.id, candidate);
    const url = normalizedPostUrl(candidate.postUrl);
    if (url && !byUrl.has(url)) byUrl.set(url, candidate);
  }
  const lookup = { byId, byUrl };
  collectionPostLookupCache.set(collection, lookup);
  return lookup;
};
const findQuotedPostInCollection = (
  embedded: EmbeddedPost | undefined,
  collection: Collection | undefined,
  owner: Post,
  fallbackUsername?: string,
) => {
  if (
    !embedded ||
    !collection ||
    !(
      sameHandle(embedded.username, owner.username) ||
      sameHandle(embedded.username, fallbackUsername)
    )
  )
    return undefined;
  const { byId, byUrl } = getCollectionPostLookup(collection);
  const embeddedId =
    embedded.id?.trim() || idFromPostUrl(embedded.postUrl || "")?.[2] || "";
  if (embeddedId) {
    const found = byId.get(embeddedId);
    if (found) return found;
  }
  const embeddedUrl = normalizedPostUrl(embedded.postUrl);
  return embeddedUrl ? byUrl.get(embeddedUrl) : undefined;
};
const mediaTypeText = (media?: Media[]) => {
  if (!media?.length) return "";
  if (media.some(isVideoMedia)) return "video";
  if (media.some(isImageMedia)) return "photo";
  return "media";
};
const mediaUrlsText = (media?: Media[]) =>
  media
    ?.map((item) => item.url)
    .filter(Boolean)
    .join(",") || "";
type ArticleInfo = { title?: string; url?: string; body?: string };
const articleUrlPattern =
  /(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/i\/article\/\d+[^\s)]*/i;
const articleUrlGlobalPattern =
  /(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/i\/article\/\d+[^\s)]*/gi;
const rawMediaItems = (post: Post): Media[] =>
  splitList(post.raw?.["メディアURL"] || "").map((url) => ({
    url,
    type: post.raw?.["メディア種類"] || mediaTypeText([{ url }]) || undefined,
  }));
const articleHeroMedia = (post: Post) =>
  displayMediaItems([...(post.media || []), ...rawMediaItems(post)]).find(
    isImageMedia,
  );
const articleUrlFromPost = (post: Post) =>
  post.article?.url ||
  post.urls?.find((url) => articleUrlPattern.test(url)) ||
  articleUrlPattern.exec(post.text)?.[0] ||
  "";
const postArticleInfo = (post: Post): ArticleInfo | undefined => {
  const raw = post.raw || {};
  const title = post.article?.title || raw["記事タイトル"] || "";
  const url = articleUrlFromPost(post) || raw["記事URL"] || "";
  const body = post.article?.body || raw["記事本文"] || "";
  if (!title && !url && !body) return undefined;
  return { title, url, body };
};
const postTextWithoutArticleUrl = (post: Post) => {
  const hasArticleUrl =
    !!postArticleInfo(post)?.url ||
    post.urls?.some((url) => articleUrlPattern.test(url));
  return post.text
    .replace(articleUrlGlobalPattern, "")
    .replace(hasArticleUrl ? /https?:\/\/t\.co\/[A-Za-z0-9_%-]+/gi : /$^/, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
};
const urlsWithoutArticleUrl = (post: Post) =>
  post.urls?.filter((url) => !articleUrlPattern.test(url));
const articleExcerpt = (value?: string, length = 88) => {
  const text = (value || "").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length)}…` : text;
};
const articleParagraphs = (value?: string) =>
  (value || "")
    .split(/\n{2,}|\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
const postTypeExportValue = (type?: PostType) =>
  type && type !== "unknown" ? type : "tweet";
const safeFileName = (value: string) =>
  (value || "tweets")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
const downloadTextFile = (
  filename: string,
  content: string,
  type = "text/csv;charset=utf-8",
) => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
const embeddedCsvHeaders = (prefix: string) => [
  `${prefix}: ID`,
  `${prefix}: 種類`,
  `${prefix}: 本文`,
  `${prefix}: 投稿URL`,
  `${prefix}: 投稿者名`,
  `${prefix}: 投稿者ユーザー名`,
  `${prefix}: 表示回数`,
  `${prefix}: ブックマーク数`,
  `${prefix}: いいね数`,
  `${prefix}: リポスト数`,
  `${prefix}: 返信数`,
  `${prefix}: 引用数`,
  `${prefix}: 日付`,
  `${prefix}: メディア種類`,
  `${prefix}: メディアURL`,
  `${prefix}: メディアの代替テキスト`,
];
const xporterCsvHeaders = [
  "ID",
  "本文",
  "投稿URL",
  "言語",
  "種類",
  "投稿者名",
  "投稿者ユーザー名",
  "投稿者プロフィール画像URL",
  "表示回数",
  "ブックマーク数",
  "いいね数",
  "リポスト数",
  "返信数",
  "引用数",
  "日付",
  "リンク",
  "メディア種類",
  "メディアURL",
  "メディアの代替テキスト",
  "記事タイトル",
  "記事URL",
  "記事本文",
  "返信先の投稿 ID",
  "返信先ユーザー名",
  "会話 ID",
  ...embeddedCsvHeaders("返信先の投稿"),
  ...embeddedCsvHeaders("返信先投稿内の引用"),
  ...embeddedCsvHeaders("引用された投稿"),
];
const embeddedCsvValues = (post?: EmbeddedPost) => [
  post?.id || "",
  postTypeExportValue(post?.type),
  post?.text || "",
  post?.postUrl || "",
  post?.authorName || "",
  normalizeHandle(post?.username),
  post?.viewCount ?? "",
  post?.sourceBookmarkCount ?? "",
  post?.likeCount ?? "",
  post?.repostCount ?? "",
  post?.replyCount ?? "",
  post?.quoteCount ?? "",
  post?.createdAt ? csvDateText(post.createdAt) : "",
  mediaTypeText(post?.media),
  mediaUrlsText(post?.media),
  post?.media?.map((item) => item.altText || "").join("|") || "",
];
const collectionToXporterCsv = (collection: Collection) => {
  const rows = collection.posts
    .slice()
    .sort((a, b) => dateTimestamp(b.createdAt) - dateTimestamp(a.createdAt))
    .map((post) => [
      post.id,
      displayPostText(post.text),
      postCanonicalUrl(post, collection.accountProfile?.username),
      post.language || "",
      postTypeExportValue(post.type),
      !isUnknownAuthorName(post.authorName)
        ? post.authorName
        : collection.accountProfile?.displayName || "",
      normalizeHandle(post.username || collection.accountProfile?.username),
      post.authorAvatarUrl || collection.accountProfile?.avatarUrl || "",
      post.viewCount ?? "",
      post.sourceBookmarkCount ?? "",
      post.likeCount ?? "",
      post.repostCount ?? "",
      post.replyCount ?? "",
      post.quoteCount ?? "",
      csvDateText(post.createdAt),
      post.urls?.join(",") || "",
      mediaTypeText(post.media),
      mediaUrlsText(post.media),
      post.media?.map((item) => item.altText || "").join("|") || "",
      postArticleInfo(post)?.title || "",
      postArticleInfo(post)?.url || "",
      postArticleInfo(post)?.body || "",
      post.replyToPostId || post.repliedPost?.id || "",
      normalizeHandle(post.replyToUsername || post.repliedPost?.username),
      post.conversationId || "",
      ...embeddedCsvValues(post.repliedPost),
      ...embeddedCsvValues(post.repliedPost?.quotedPost),
      ...embeddedCsvValues(post.quotedPost),
    ]);
  return `\ufeff${[xporterCsvHeaders, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
};
const audienceCsvHeaders = [
  "id",
  "username",
  "name",
  "bio",
  "location",
  "url",
  "followers_count",
  "following_count",
  "tweet_count",
  "listed_count",
  "verified",
  "protected",
  "created_at",
  "profile_image_url",
  "profile_url",
  "list_type",
  "target_username",
];
const collectionToAudienceCsv = (collection: Collection) =>
  `\ufeff${Papa.unparse(
    {
      fields: audienceCsvHeaders,
      data: (collection.people || []).map((user) => [
        user.id,
        user.username,
        user.name,
        user.bio,
        user.location,
        user.url,
        user.followersCount,
        user.followingCount,
        user.tweetCount,
        user.listedCount,
        user.verified,
        user.protected,
        user.createdAt,
        user.profileImageUrl,
        user.profileUrl,
        collection.audienceType,
        collection.audienceOwner,
      ]),
    },
    { newline: "\r\n" },
  )}`;
const editableSourceText = (collection: Collection) =>
  collection.sourceText ??
  (collection.dataKind === "audience"
    ? collectionToAudienceCsv(collection)
    : collectionToXporterCsv(collection));
const originalSourceText = (collection: Collection) =>
  collection.originalSourceText ??
  collection.sourceText ??
  (collection.dataKind === "audience"
    ? collectionToAudienceCsv(collection)
    : collectionToXporterCsv(collection));
const sourceFileName = (collection: Collection) =>
  `${safeFileName(collection.title) || "tweets"}.${collection.sourceFormat === "XML" ? "xml" : collection.sourceFormat === "JSON" ? "json" : "csv"}`;
const scrollPageTop = () => {
  const reset = () => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    document
      .querySelector<HTMLElement>(".phone-frame")
      ?.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };
  window.requestAnimationFrame(() => {
    reset();
    window.requestAnimationFrame(reset);
  });
};
type CsvTableData = { headers: string[]; rows: string[][] };
type CsvSearchResult = {
  key: string;
  rowIndex: number;
  columnIndex: number;
  header: boolean;
};
const normalizeCsvRow = (row: unknown[], width: number) =>
  Array.from({ length: width }, (_, i) => String(row[i] ?? ""));
const csvTextToTable = (value: string): CsvTableData => {
  const parsed = Papa.parse<string[]>(value.replace(/^\ufeff/, ""), {
    skipEmptyLines: false,
  });
  const rawRows = (parsed.data || []).filter((row) =>
    row.some((cell) => String(cell ?? "").length > 0),
  );
  const width = Math.max(1, ...rawRows.map((row) => row.length));
  const headerRow = rawRows[0] || [];
  const headers = normalizeCsvRow(headerRow, width).map(
    (header, index) => header || `列${index + 1}`,
  );
  const rows = rawRows.slice(1).map((row) => normalizeCsvRow(row, width));
  return { headers, rows };
};
const csvTableToText = ({ headers, rows }: CsvTableData) =>
  `\ufeff${Papa.unparse({ fields: headers, data: rows }, { newline: "\r\n" })}`;
const createManualPost = (
  collection: Collection,
  draft: ManualPostDraft,
): Post => {
  const urlMatch = idFromPostUrl(draft.postUrl);
  const username = normalizeHandle(
    urlMatch?.[1] || collection.accountProfile?.username,
  ).replace(/^@/, "");
  const media = splitList(draft.mediaUrls).map((url) => ({
    url,
    type: isVideoMedia({ url }) ? "video" : "photo",
  }));
  const createdAt = draft.createdAt
    ? new Date(draft.createdAt).toISOString()
    : new Date().toISOString();
  return {
    id: urlMatch?.[2] || createId("manual"),
    text: draft.text.trim(),
    createdAt,
    authorName:
      collection.accountProfile?.displayName ||
      collection.posts.find((post) => !isUnknownAuthorName(post.authorName))
        ?.authorName ||
      collection.title,
    username,
    authorAvatarUrl:
      profileAvatarSrc(collection.accountProfile) || defaultProfileIcon,
    language: draft.language.trim(),
    type: draft.type,
    media: media.length ? media : undefined,
    replyCount: numericDraftValue(draft.replyCount),
    repostCount: numericDraftValue(draft.repostCount),
    likeCount: numericDraftValue(draft.likeCount),
    quoteCount: numericDraftValue(draft.quoteCount),
    sourceBookmarkCount: numericDraftValue(draft.bookmarkCount),
    viewCount: numericDraftValue(draft.viewCount),
    postUrl: draft.postUrl.trim() || undefined,
    urls: splitList(draft.postUrl).filter(Boolean),
    raw: { manual: "true" },
  };
};

const messages = {
  ja: {
    appName: "ついびゅ",
    languageName: "日本語",
    nav: {
      home: "ホーム",
      bookmarks: "ブックマーク",
      collections: "コレクション",
      import: "データ追加",
      fetch: "取得",
      settings: "設定",
      info: "データ情報",
    },
    titles: {
      collections: "コレクション",
      bookmarks: "ブックマーク",
      import: "データ追加",
      fetch: "ついとる取得",
      settings: "設定",
      info: "データ情報",
    },
    searchSuffix: "を検索",
    cancel: "キャンセル",
    menu: "メニュー",
    search: "検索",
    brandCounts: (posts: number, collections: number, locale: string) =>
      `${numberText(posts, locale)} 件のツイート\n${numberText(collections, locale)} 件のコレクション`,
    labels: {
      account: "アカウント",
      keyword: "キーワード",
      hashtag: "ハッシュタグ",
    } satisfies Record<CollectionType, string>,
    tabs: {
      posts: "ツイート",
      replies: "返信",
      reposts: "リツイート",
      media: "メディア",
      latest: "最新",
      popular: "人気",
      sort: "並べ替え",
      newest: "新しい順",
      oldest: "古い順",
    },
    searchTabs: {
      top: "話題のツイート",
      latest: "最新",
      oldest: "最古",
      media: "メディア",
    },
    searchEmpty: {
      title: (query: string) =>
        query ? `「${query}」の検索結果はありません` : "検索結果はありません",
      body: "別のキーワードを検索するか、検索条件を確認してください。",
    },
    advancedSearch: {
      title: "高度な検索",
      filters: "対象",
      includeReposts: "リツイートを含める",
      engagement: "エンゲージメント",
      minReplies: "返信の最小件数",
      minLikes: "いいねの最小件数",
      minReposts: "リツイートの最小件数",
      exampleReplies: "例: 280 · 返信が280件以上のツイート",
      exampleLikes: "例: 280 · いいねが280件以上のツイート",
      exampleReposts: "例: 280 · リツイートが280件以上のツイート",
      dates: "日付",
      since: "次の日付以降",
      until: "次の日付以前",
      clear: "クリア",
    },
    postCount: (count: number, locale: string) =>
      `${numberText(count, locale)}件のツイート`,
    resultCount: (query: string, count: number, locale: string) =>
      `「${query}」 ${numberText(count, locale)}件`,
    noPosts: "条件に一致するツイートがありません",
    joined: (value: string) => `${value} に登録`,
    following: "フォロー中",
    followers: "フォロワー",
    profile: {
      changePhoto: "写真を変更",
      edit: "プロフィールを編集",
      mediaEdit: "メディアを編集",
      save: "保存",
      apply: "適用",
      next: "次へ",
      name: "名前",
      bio: "メモ",
      editImage: "画像を変更",
      removeImage: "画像を削除",
      imageUrl: "画像URL",
      imageUrlPlaceholder: "https://example.com/image.jpg",
      imageFailed: "画像URLはURL形式で入力してください",
      imageSize: "サイズ",
    },
    unknownAuthor: "不明なユーザー",
    renameCollection: "コレクション名変更",
    renameCollectionPrompt: "名前を入力",
    mediaAlt: "ツイートメディア",
    savedEmpty: "保存したツイートはありません",
    postMenu: {
      openUrl: "ツイートURLを開く",
      copyUrl: "ツイートURLをコピー",
      copyText: "ツイートテキストをコピー",
      viewData: "ツイートデータの詳細",
      copyData: "ツイートデータをコピー",
      dataTitle: "ツイートデータ",
      copiedUrl: "ツイートURLをコピーしました",
      copiedText: "ツイートテキストをコピーしました",
      copiedData: "ツイートデータをコピーしました",
      copyFailed: "コピーに失敗しました",
    },
    import: {
      title: "データを追加",
      body: "CSV、XML、JSON、XLSXの投稿データやフォロワー／フォロー中リストを読み込めます。同じ種類のファイルを複数選ぶと結合します。",
      sourcesTitle: "ツイートの取得方法",
      sourcesLead:
        "必要な人向けの補足です。基本はCSV/XML/JSONを用意して読み込んでください。",
      recommended: "補足",
      sourceOfficialTitle: "X公式API",
      sourceOfficialBody:
        "取得したX API v2のJSONレスポンスを貼り付けるか、JSONファイルとして読み込めます。",
      sourceOfficialLink: "公式API",
      sourceXporterTitle: "XPorter",
      sourceXporterBody:
        "CSV/JSONを書き出せるオープンソースのChrome拡張機能です。",
      sourceXporterLink: "GitHub",
      sourceManualTitle: "手動CSV",
      sourceManualBody:
        "TwExportly、TwSearchExport、TwiBot、ついすぽ -Tweet Export- などのCSV形式に対応しています。",
      chooseFile: "ファイルを選択",
      changeFile: "タップして変更",
      downloadToolsTitle: "取得用ファイル",
      downloadPython: "Python取得スクリプトをDL",
      kind: "表示する種類",
      titleLabel: "タイトル（任意）",
      titlePlaceholder: "例: @OpenAI / #AI",
      loading: "読み込み中…",
      submit: "読み込んで追加",
      privacy: "データはブラウザ内だけで処理・保存されます。",
      failure: "読み込みに失敗しました",
      mixedTypesError:
        "アカウント形式とキーワード形式が混在しています。同じ種類のファイルを選択してください。",
      accountIdentityMissing:
        "アカウントを特定できないファイルが含まれています。アカウント名またはユーザー名を確認してください。",
      accountMismatch:
        "異なるアカウントのファイルが含まれています。同じアカウントのファイルを選択してください。",
      keywordIdentityMissing:
        "検索キーワードを特定できないファイルが含まれています。キーワードが記録されたファイルを選択してください。",
      keywordMismatch:
        "異なる検索キーワードのファイルが含まれています。同じキーワードのファイルを選択してください。",
      mergeTarget: "追加先のコレクション",
      createNewCollection: "新しいコレクションとして追加",
      targetMissing:
        "追加先のコレクションが見つかりません。もう一度選択してください。",
      audienceType: "リストの種類",
      audienceFollowers: "フォロワー",
      audienceFollowing: "フォロー中",
      audienceVerifiedFollowers: "認証済みフォロワー",
      audienceOwner: "対象アカウント",
      audienceOwnerPlaceholder: "例: @OpenAI",
      audienceRequired: "リストの種類と対象アカウントを入力してください。",
      audienceTypeMissing: "フォロワー／フォロー中の種類を指定してください。",
      audienceTypeMismatch: "異なる種類のユーザーリストが混在しています。",
      audienceOwnerMissing:
        "対象アカウントを特定できません。アカウント名を入力してください。",
      audienceOwnerMismatch: "対象アカウントが異なるリストは結合できません。",
      audienceSearch: "名前またはユーザー名で検索",
      audienceListGroup: "フォローリスト",
      audienceUsers: "人",
      audiencePosts: "投稿",
      audienceMultipleTypes: "複数種類を自動判定",
      audienceEmpty: "このリストにユーザーはいません。",
      audienceWarningCount: "警告",
      warningCount: "件の注意",
    },
    settings: {
      appearance: "表示",
      displayMode: "表示モード",
      language: "言語",
      font: "フォント",
      autoRegion: "自動（地域に合わせる）",
      localData: "ローカルデータ",
      legal: "規約とプライバシー",
      terms: "利用規約",
      privacyPolicy: "プライバシーポリシー",
      delete: "削除",
      note: "ツイートデータ、設定、ブックマークはこのブラウザのローカルストレージに保存されます。",
    },
    confirm: {
      deleteBookmarksTitle: "ブックマークを削除しますか？",
      deleteBookmarksBody:
        "この操作は取り消せません。保存したブックマークがこのブラウザから削除されます。",
      deleteCollectionTitle: "コレクションを削除しますか？",
      deleteCollectionBody: (title: string) =>
        `「${title}」と、その中のツイートデータを削除します。この操作は取り消せません。`,
      deleteRowTitle: "この行を削除しますか？",
      deleteRowBody: (rowNumber: number) =>
        `${rowNumber}行目を削除します。この操作は取り消せません。`,
      deleteAction: "削除",
      cancelAction: "キャンセル",
    },
    legal: {
      termsTitle: "利用規約",
      privacyTitle: "プライバシーポリシー",
      open: "開く",
      close: "閉じる",
      termsSections: [
        {
          heading: "本アプリについて",
          body: "本アプリは、ユーザーが用意したCSV/XML/JSON等のツイートデータをブラウザ内で閲覧・整理するためのローカルビューアです。X Corp.、Twitter、各取得ツールとは提携していません。",
        },
        {
          heading: "利用者の責任",
          body: "インポートするデータの取得、保存、利用については、利用者自身の責任で行ってください。Xおよび利用する取得ツールの規約、法令、第三者の権利を尊重してください。",
        },
        {
          heading: "禁止事項",
          body: "不正取得したデータの利用、第三者の権利を侵害する利用、違法または迷惑行為につながる利用を禁止します。",
        },
        {
          heading: "免責",
          body: "本アプリの動作、表示内容、データの完全性・正確性・保存継続性は保証されません。重要なデータは必ず別途バックアップしてください。",
        },
        {
          heading: "変更",
          body: "本アプリの機能や本規約は、必要に応じて変更される場合があります。",
        },
      ],
      privacySections: [
        {
          heading: "処理するデータ",
          body: "本アプリは、ユーザーが選択または貼り付けたCSV/XML/JSONデータ、ブックマーク、表示設定、コレクション情報を扱います。",
        },
        {
          heading: "保存場所",
          body: "読み込んだツイートデータ、設定、ブックマークは、このブラウザのローカルストレージに保存されます。",
        },
        {
          heading: "外部送信",
          body: "通常の利用では、インポートしたファイル内容を本アプリのサーバーへ送信しません。外部リンクを開いた場合は、リンク先サービスのポリシーが適用されます。",
        },
        {
          heading: "削除",
          body: "コレクションやブックマークはアプリ内の削除機能で削除できます。ブラウザのサイトデータを削除すると、保存済みデータも削除されます。",
        },
        {
          heading: "注意",
          body: "共有端末や公共端末では、インポートしたデータがブラウザ内に残る可能性があります。利用後は必要に応じてデータを削除してください。",
        },
      ],
    },
    theme: { light: "Light", dark: "Dark", system: "System" },
    font: { noto: "Noto Sans + Inter", system: "システム標準フォント" },
    infoLabels: {
      target: "表示するコレクション",
      collection: "コレクション",
      type: "種類",
      posts: "ツイート数",
      period: "期間",
      source: "ソース",
      imported: "読み込み日時",
      format: "形式",
    },
    infoActions: { addPost: "ツイートを追加", exportCsv: "CSVを書き出し" },
    sourceEditor: {
      title: "ソースデータ",
      body: "CSV/XML/JSONを直接編集できます。保存するとこのコレクションを再読み込みし、ホームにも反映されます。",
      generated:
        "元ファイルの内容が保存されていないため、現在の投稿からXPorter形式のCSVを生成して表示しています。",
      loadGenerated: "CSV編集を開く",
      largeGenerated:
        "データが大きいため、CSV編集欄は必要なときだけ生成します。",
      save: "変更を保存",
      reset: "読み込み時に戻す",
      fullscreen: "全画面で編集",
      closeFullscreen: "全画面を閉じる",
      saved: "ソースデータを保存しました",
      resetDone: "読み込み時の状態に戻しました",
      error: "解析できませんでした",
    },
    addPost: {
      title: "ツイートを追加",
      text: "本文",
      textPlaceholder: "ツイート本文を入力",
      postUrl: "投稿URL",
      postUrlPlaceholder: "https://x.com/user/status/...",
      createdAt: "投稿日時",
      type: "種類",
      language: "言語",
      mediaUrls: "メディアURL",
      mediaHelp: "複数ある場合は改行またはカンマ区切り",
      replyCount: "返信数",
      repostCount: "リツイート数",
      likeCount: "いいね数",
      quoteCount: "引用数",
      bookmarkCount: "ブックマーク数",
      viewCount: "表示回数",
      save: "追加",
    },
    filter: {
      title: "フィルター",
      mediaOnly: "メディアを含むツイートのみ",
      apply: "適用",
    },
    detail: {
      title: "ツイート",
      back: "戻る",
      origin: (title: string) => `${title} のアーカイブ`,
      open: "Xで開く",
      views: (count: number, locale: string) =>
        `${numberText(count, locale)} 件の表示`,
    },
    empty: {
      title: "アーカイブを読み込む",
      body: "CSV、XML、またはX API JSONを追加すると、ツイートをX風の画面で閲覧できます。",
      action: "データを追加",
    },
    toast: {
      bookmarkRemoved: "ブックマークを解除しました",
      bookmarkSaved: "ブックマークに保存しました",
      importDone: (count: number, warnings: number, locale: string) =>
        `${numberText(count, locale)}件を読み込みました${warnings ? `（警告 ${numberText(warnings, locale)}件）` : ""}`,
      bookmarksCleared: "ブックマークを削除しました",
      collectionDeleted: "コレクションを削除しました",
      profilePhotoUpdated: "プロフィールを変更しました",
      profilePhotoFailed: "プロフィールを変更できませんでした",
      postAdded: "ツイートを追加しました",
      csvExported: "CSVを書き出しました",
    },
  },
  en: {
    appName: "TwView",
    languageName: "English",
    nav: {
      home: "Home",
      bookmarks: "Bookmarks",
      collections: "Collections",
      import: "Import Data",
      fetch: "Fetch",
      settings: "Settings",
      info: "Data information",
    },
    titles: {
      collections: "Collections",
      bookmarks: "Bookmarks",
      import: "Import",
      fetch: "Fetch via twtoru",
      settings: "Settings",
      info: "Data information",
    },
    searchSuffix: " search",
    cancel: "Cancel",
    menu: "Menu",
    search: "Search",
    brandCounts: (posts: number, collections: number, locale: string) =>
      `${numberText(posts, locale)} Posts\n${numberText(collections, locale)} Collections`,
    labels: {
      account: "Account",
      keyword: "Keyword",
      hashtag: "Hashtag",
    } satisfies Record<CollectionType, string>,
    tabs: {
      posts: "Posts",
      replies: "Replies",
      reposts: "Retweets",
      media: "Media",
      latest: "Latest",
      popular: "Popular",
      sort: "Sort",
      newest: "Newest",
      oldest: "Oldest",
    },
    searchTabs: {
      top: "Top",
      latest: "Latest",
      oldest: "Oldest",
      media: "Media",
    },
    searchEmpty: {
      title: (query: string) =>
        query ? `No results for "${query}"` : "No results",
      body: "Try searching for another keyword or checking your search terms.",
    },
    advancedSearch: {
      title: "Advanced search",
      filters: "Filters",
      includeReposts: "Include retweets",
      engagement: "Engagement",
      minReplies: "Minimum replies",
      minLikes: "Minimum likes",
      minReposts: "Minimum reposts",
      exampleReplies: "Example: 280 · Posts with at least 280 replies",
      exampleLikes: "Example: 280 · Posts with at least 280 likes",
      exampleReposts: "Example: 280 · Posts with at least 280 reposts",
      dates: "Dates",
      since: "Since this date",
      until: "Until this date",
      clear: "Clear",
    },
    postCount: (count: number, locale: string) =>
      `${numberText(count, locale)} posts`,
    resultCount: (query: string, count: number, locale: string) =>
      `"${query}" ${numberText(count, locale)} results`,
    noPosts: "No posts match the current filters",
    joined: (value: string) => `Joined ${value}`,
    following: "Following",
    followers: "Followers",
    profile: {
      changePhoto: "Change photo",
      edit: "Edit profile",
      mediaEdit: "Edit media",
      save: "Save",
      apply: "Apply",
      next: "Next",
      name: "Name",
      bio: "Memo",
      editImage: "Change image",
      removeImage: "Remove image",
      imageUrl: "Image URL",
      imageUrlPlaceholder: "https://example.com/image.jpg",
      imageFailed: "Enter a valid image URL",
      imageSize: "Size",
    },
    unknownAuthor: "Unknown author",
    renameCollection: "Rename collection",
    renameCollectionPrompt: "Enter name",
    mediaAlt: "Post media",
    savedEmpty: "No saved posts yet",
    postMenu: {
      openUrl: "Open post URL",
      copyUrl: "Copy post URL",
      copyText: "Copy post text",
      viewData: "View post data",
      copyData: "Copy post data",
      dataTitle: "Post data",
      copiedUrl: "Post URL copied",
      copiedText: "Post text copied",
      copiedData: "Post data copied",
      copyFailed: "Copy failed",
    },
    import: {
      title: "Add data",
      body: "Import posts and follower/following lists from CSV, XML, JSON, or XLSX. Select multiple files of the same type to combine them.",
      sourcesTitle: "How to get tweets",
      sourcesLead:
        "A quiet note for users who need it. In most cases, prepare a CSV/XML/JSON file and import it here.",
      recommended: "Note",
      sourceOfficialTitle: "X API",
      sourceOfficialBody:
        "Paste an X API v2 JSON response here, or import it as a JSON file.",
      sourceOfficialLink: "Official API",
      sourceXporterTitle: "XPorter",
      sourceXporterBody:
        "An open-source Chrome extension for exporting CSV/JSON.",
      sourceXporterLink: "GitHub",
      sourceManualTitle: "Manual CSV",
      sourceManualBody:
        "Supports CSV formats from TwExportly, TwSearchExport, TwiBot, Tsuisupo -Tweet Export-, and similar tools.",
      chooseFile: "Choose a file",
      changeFile: "Tap to change",
      downloadToolsTitle: "Download helpers",
      downloadPython: "Download Python fetcher",
      kind: "Collection type",
      titleLabel: "Title (optional)",
      titlePlaceholder: "Example: @OpenAI / #AI",
      loading: "Importing…",
      submit: "Import and add",
      privacy: "Data is processed and saved only in this browser.",
      failure: "Import failed",
      mixedTypesError:
        "The selection mixes account and keyword files. Select files of the same type.",
      accountIdentityMissing:
        "An account cannot be identified in one or more files. Check that each file includes an account name or username.",
      accountMismatch:
        "The files belong to different accounts. Select files from the same account.",
      keywordIdentityMissing:
        "A search keyword cannot be identified in one or more files. Select files that include the keyword.",
      keywordMismatch:
        "The files use different search keywords. Select files with the same keyword.",
      mergeTarget: "Add to collection",
      createNewCollection: "Create a new collection",
      targetMissing:
        "The destination collection could not be found. Select it again.",
      audienceType: "List type",
      audienceFollowers: "Followers",
      audienceFollowing: "Following",
      audienceVerifiedFollowers: "Verified followers",
      audienceOwner: "Target account",
      audienceOwnerPlaceholder: "Example: @OpenAI",
      audienceRequired: "Choose a list type and enter the target account.",
      audienceTypeMissing:
        "Choose whether this is a followers or following list.",
      audienceTypeMismatch: "The selection mixes different user-list types.",
      audienceOwnerMissing:
        "The target account could not be identified. Enter its username.",
      audienceOwnerMismatch:
        "Lists for different target accounts cannot be combined.",
      audienceSearch: "Search name or username",
      audienceListGroup: "User lists",
      audienceUsers: "users",
      audiencePosts: "Posts",
      audienceMultipleTypes: "Types detected from filenames",
      audienceEmpty: "There are no users in this list.",
      audienceWarningCount: "Warnings",
      warningCount: "warnings",
    },
    settings: {
      appearance: "APPEARANCE",
      displayMode: "Display mode",
      language: "Language",
      font: "Font",
      autoRegion: "Auto by region",
      localData: "LOCAL DATA",
      legal: "LEGAL AND PRIVACY",
      terms: "Terms of use",
      privacyPolicy: "Privacy policy",
      delete: "Delete",
      note: "Posts, settings, and bookmarks are saved in this browser’s local storage.",
    },
    confirm: {
      deleteBookmarksTitle: "Delete bookmarks?",
      deleteBookmarksBody:
        "This cannot be undone. Saved bookmarks will be removed from this browser.",
      deleteCollectionTitle: "Delete collection?",
      deleteCollectionBody: (title: string) =>
        `"${title}" and its posts will be deleted. This cannot be undone.`,
      deleteRowTitle: "Delete this row?",
      deleteRowBody: (rowNumber: number) =>
        `Row ${rowNumber} will be deleted. This cannot be undone.`,
      deleteAction: "Delete",
      cancelAction: "Cancel",
    },
    legal: {
      termsTitle: "Terms of use",
      privacyTitle: "Privacy policy",
      open: "Open",
      close: "Close",
      termsSections: [
        {
          heading: "About this app",
          body: "This app is a local viewer for browsing and organizing tweet data from CSV/XML/JSON data prepared by the user. It is not affiliated with X Corp., Twitter, or any export tool.",
        },
        {
          heading: "User responsibility",
          body: "You are responsible for how you obtain, store, and use imported data. Please respect the terms of X, any export tools you use, applicable laws, and third-party rights.",
        },
        {
          heading: "Prohibited use",
          body: "Do not use this app with unlawfully obtained data, for rights-infringing activity, or for illegal or abusive purposes.",
        },
        {
          heading: "Disclaimer",
          body: "The app does not guarantee operation, display accuracy, data completeness, or continued storage. Keep separate backups of important data.",
        },
        {
          heading: "Changes",
          body: "Features and these terms may be updated when necessary.",
        },
      ],
      privacySections: [
        {
          heading: "Data processed",
          body: "This app handles CSV/XML/JSON data selected or pasted by the user, bookmarks, display settings, and collection information.",
        },
        {
          heading: "Storage location",
          body: "Imported tweet data, settings, and bookmarks are saved in this browser’s local storage.",
        },
        {
          heading: "External transmission",
          body: "During normal use, imported file contents are not sent to this app’s server. If you open external links, the destination service’s policy applies.",
        },
        {
          heading: "Deletion",
          body: "Collections and bookmarks can be deleted in the app. Clearing browser site data will also remove saved data.",
        },
        {
          heading: "Note",
          body: "On shared or public devices, imported data may remain in the browser. Delete data after use when needed.",
        },
      ],
    },
    theme: { light: "Light", dark: "Dark", system: "System" },
    font: { noto: "Noto Sans + Inter", system: "System default" },
    infoLabels: {
      target: "Collection to show",
      collection: "Collection",
      type: "Type",
      posts: "Posts",
      period: "Period",
      source: "Source",
      imported: "Imported",
      format: "Format",
    },
    infoActions: { addPost: "Add tweet", exportCsv: "Export CSV" },
    sourceEditor: {
      title: "Source data",
      body: "Edit the CSV/XML/JSON directly. Saving re-imports this collection and updates Home immediately.",
      generated:
        "The original file text was not saved, so this viewer shows a generated XPorter-style CSV from the current posts.",
      loadGenerated: "Open CSV editor",
      largeGenerated:
        "This data is large, so the CSV editor is generated only when needed.",
      save: "Save changes",
      reset: "Reset to imported file",
      fullscreen: "Edit fullscreen",
      closeFullscreen: "Close fullscreen",
      saved: "Source data saved",
      resetDone: "Reset to the imported file",
      error: "Could not parse the source data",
    },
    addPost: {
      title: "Add tweet",
      text: "Text",
      textPlaceholder: "Enter tweet text",
      postUrl: "Post URL",
      postUrlPlaceholder: "https://x.com/user/status/...",
      createdAt: "Created at",
      type: "Type",
      language: "Language",
      mediaUrls: "Media URLs",
      mediaHelp: "Use new lines or commas for multiple URLs",
      replyCount: "Replies",
      repostCount: "Retweets",
      likeCount: "Likes",
      quoteCount: "Quotes",
      bookmarkCount: "Bookmarks",
      viewCount: "Views",
      save: "Add",
    },
    filter: {
      title: "Filter",
      mediaOnly: "Posts with media only",
      apply: "Apply",
    },
    detail: {
      title: "Post",
      back: "Back",
      origin: (title: string) => `${title} archive`,
      open: "Open in X",
      views: (count: number, locale: string) =>
        `${numberText(count, locale)} views`,
    },
    empty: {
      title: "Import an archive",
      body: "Add a CSV, XML, or X API JSON file to browse posts in an X-style view.",
      action: "Add data",
    },
    toast: {
      bookmarkRemoved: "Bookmark removed",
      bookmarkSaved: "Saved to bookmarks",
      importDone: (count: number, warnings: number, locale: string) =>
        `${numberText(count, locale)} posts imported${warnings ? ` (${numberText(warnings, locale)} warnings)` : ""}`,
      bookmarksCleared: "Bookmarks deleted",
      collectionDeleted: "Collection deleted",
      profilePhotoUpdated: "Profile updated",
      profilePhotoFailed: "Could not update profile",
      postAdded: "Tweet added",
      csvExported: "CSV exported",
    },
  },
};
type Copy = typeof messages.ja;

function App() {
  const savedSettings = load<SettingsState>(settingsKey, {});
  const [collections, setCollections] = useState<Collection[]>(() =>
    load(collectionsKey, []),
  );
  const collectionsRef = useRef(collections);
  collectionsRef.current = collections;
  const importQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [collectionsStorageReady, setCollectionsStorageReady] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(() =>
    load<string | null>("x-archive-active", null),
  );
  const [activeAudienceType, setActiveAudienceType] =
    useState<AudienceType | null>(null);
  const [bookmarks, setBookmarks] = useState<string[]>(() =>
    load(bookmarksKey, []),
  );
  const [view, setView] = useState<View>(() =>
    load<View>("x-archive-view", "timeline"),
  );
  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedSearchFilters>(
    () => ({
      ...emptyAdvancedFilters,
      includeReposts: load<boolean>(searchIncludeRepostsKey, false) === true,
    }),
  );
  useEffect(() => {
    saveJson(searchIncludeRepostsKey, advancedFilters.includeReposts);
  }, [advancedFilters.includeReposts]);
  const [confirmingClearBookmarks, setConfirmingClearBookmarks] =
    useState(false);
  const [renamingCollection, setRenamingCollection] =
    useState<Collection | null>(null);
  const [deletingCollection, setDeletingCollection] =
    useState<Collection | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [detail, setDetail] = useState<Post | null>(null);
  const [detailCollectionId, setDetailCollectionId] = useState<string | null>(
    null,
  );
  const [mediaViewer, setMediaViewer] = useState<MediaViewerState | null>(null);
  const [infoCollectionId, setInfoCollectionId] = useState("");
  const [addingPostCollection, setAddingPostCollection] =
    useState<Collection | null>(null);
  const [toast, setToast] = useState("");
  const [theme, setTheme] = useState<Theme>(
    () => savedSettings.theme || "system",
  );
  const [language, setLanguage] = useState<LanguageSetting>(
    () => savedSettings.language || "auto",
  );
  const [font, setFont] = useState<FontSetting>(() =>
    resolveFont(savedSettings.font),
  );
  const detailHydrated = useRef(false);
  const active = collections.find((c) => c.id === activeId) ?? collections[0];
  const detailCollection =
    collections.find((c) => c.id === detailCollectionId) ?? active;
  const infoCollection =
    collections.find((c) => c.id === infoCollectionId) ?? active;
  const appLanguage = useMemo(() => resolveLanguage(language), [language]);
  const locale = localeOf(appLanguage);
  const copy = messages[appLanguage];

  useEffect(() => {
    let cancelled = false;
    void loadCollectionsFromDatabase()
      .then((stored) => {
        if (cancelled) return;
        if (stored) {
          collectionsRef.current = stored;
          setCollections(stored);
        }
        setCollectionsStorageReady(true);
      })
      .catch(() => {
        if (!cancelled) setCollectionsStorageReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!collectionsStorageReady) return;
    const loader = document.getElementById("app-startup-loader");
    if (!loader) return;
    loader.classList.add("is-hidden");
    const timer = window.setTimeout(() => loader.remove(), 180);
    return () => window.clearTimeout(timer);
  }, [collectionsStorageReady]);

  useEffect(() => {
    if (!collections.length && view === "info") setView("import");
  }, [collections.length, view]);

  useEffect(() => {
    if (!collectionsStorageReady) return;
    const withoutSource = collectionsWithoutSourceText(collections);
    if (collections.some(isLargeCollection)) {
      const compactCollections = collectionsWithoutRawRows(withoutSource);
      void saveCollectionsToDatabase(compactCollections).then(
        (databaseSaved) => {
          if (!databaseSaved) {
            const localSaved = saveJson(collectionsKey, compactCollections);
            if (!localSaved)
              setToast(
                "データが大きすぎるため、このブラウザに保存できませんでした",
              );
          }
        },
      );
      return;
    }
    const saved = saveCollections(collections);
    const databaseCopy =
      saved === "compact" || saved === "failed"
        ? collectionsWithoutRawRows(withoutSource)
        : saved === "without-source"
          ? withoutSource
          : collections;
    void saveCollectionsToDatabase(databaseCopy).then((databaseSaved) => {
      if (saved === "failed" && !databaseSaved)
        setToast("データが大きすぎるため、このブラウザに保存できませんでした");
    });
  }, [collections, collectionsStorageReady]);
  useEffect(() => {
    saveJson(bookmarksKey, bookmarks);
  }, [bookmarks]);
  useEffect(() => {
    saveJson("x-archive-active", active?.id ?? null);
  }, [active]);
  useEffect(() => {
    saveJson("x-archive-view", view);
  }, [view]);
  useEffect(() => {
    if (!detailHydrated.current) return;
    if (detail && detailCollectionId)
      saveJson(detailStateKey, {
        collectionId: detailCollectionId,
        postId: detail.id,
      });
    else localStorage.removeItem(detailStateKey);
  }, [detail, detailCollectionId]);
  useEffect(() => {
    if (detailHydrated.current || detail || mediaViewer) return;
    if (!collections.length) {
      detailHydrated.current = true;
      localStorage.removeItem(detailStateKey);
      updateDetailUrl(null);
      return;
    }
    const urlParams = new URLSearchParams(window.location.search);
    const urlPostId = urlParams.get(detailUrlParam);
    const requestedMediaParam: "photo" | "movie" | null = urlParams.has("movie")
      ? "movie"
      : urlParams.has("photo")
        ? "photo"
        : null;
    const mediaParamValue = Number.parseInt(
      urlParams.get(requestedMediaParam || "photo") || "0",
      10,
    );
    const mediaIndex = Number.isFinite(mediaParamValue)
      ? Math.max(0, mediaParamValue)
      : 0;
    if (urlPostId) {
      const urlCollection = collections.find((item) =>
        item.posts.some((post) => post.id === urlPostId),
      );
      const urlPost = urlCollection?.posts.find(
        (post) => post.id === urlPostId,
      );
      if (urlCollection && urlPost) {
        setActiveId(urlCollection.id);
        setView("timeline");
        setDetailCollectionId(urlCollection.id);
        const mediaItems = displayMediaItems(urlPost.media || []);
        const targetMedia = mediaItems.length
          ? mediaItems[Math.min(mediaIndex, mediaItems.length - 1)]
          : undefined;
        const actualMediaParam: "photo" | "movie" | null = targetMedia
          ? isVideoMedia(targetMedia)
            ? "movie"
            : "photo"
          : null;
        if (
          requestedMediaParam &&
          targetMedia &&
          requestedMediaParam === actualMediaParam
        ) {
          setMediaViewer({
            post: urlPost,
            collection: urlCollection,
            index: Math.min(mediaIndex, mediaItems.length - 1),
          });
          detailHydrated.current = true;
          return;
        }
        if (requestedMediaParam) updateDetailUrl(urlPost.id);
        setDetail(urlPost);
        detailHydrated.current = true;
        return;
      }
      updateDetailUrl(null);
    }
    const saved = load<{ collectionId?: string; postId?: string } | null>(
      detailStateKey,
      null,
    );
    if (!saved?.postId) {
      detailHydrated.current = true;
      return;
    }
    const collection =
      collections.find((item) => item.id === saved.collectionId) ??
      collections.find((item) =>
        item.posts.some((post) => post.id === saved.postId),
      );
    const post = collection?.posts.find((item) => item.id === saved.postId);
    if (!collection || !post) {
      localStorage.removeItem(detailStateKey);
      detailHydrated.current = true;
      return;
    }
    setActiveId(collection.id);
    setView("timeline");
    setDetailCollectionId(collection.id);
    setDetail(post);
    detailHydrated.current = true;
  }, [collections, detail, mediaViewer]);
  useEffect(() => {
    const handlePopState = () => {
      const urlParams = new URLSearchParams(window.location.search);
      const postId = urlParams.get(detailUrlParam);
      const requestedMediaParam: "photo" | "movie" | null = urlParams.has(
        "movie",
      )
        ? "movie"
        : urlParams.has("photo")
          ? "photo"
          : null;
      const parsedMediaIndex = Number.parseInt(
        urlParams.get(requestedMediaParam || "photo") || "0",
        10,
      );
      const mediaIndex = Number.isFinite(parsedMediaIndex)
        ? Math.max(0, parsedMediaIndex)
        : 0;
      if (!postId) {
        localStorage.removeItem(detailStateKey);
        setDetail(null);
        setDetailCollectionId(null);
        setMediaViewer(null);
        return;
      }
      const collection = collections.find((item) =>
        item.posts.some((post) => post.id === postId),
      );
      const post = collection?.posts.find((item) => item.id === postId);
      if (!collection || !post) return;
      setActiveId(collection.id);
      setView("timeline");
      setDetailCollectionId(collection.id);
      const mediaItems = displayMediaItems(post.media || []);
      const targetMedia = mediaItems.length
        ? mediaItems[Math.min(mediaIndex, mediaItems.length - 1)]
        : undefined;
      const actualMediaParam: "photo" | "movie" | null = targetMedia
        ? isVideoMedia(targetMedia)
          ? "movie"
          : "photo"
        : null;
      if (
        requestedMediaParam &&
        targetMedia &&
        requestedMediaParam === actualMediaParam
      ) {
        setDetail(null);
        setMediaViewer({
          post,
          collection,
          index: Math.min(mediaIndex, mediaItems.length - 1),
        });
      } else {
        if (requestedMediaParam) updateDetailUrl(post.id);
        setMediaViewer(null);
        setDetail(post);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [collections]);
  useEffect(() => {
    saveJson(settingsKey, { theme, language, font });
    const resolvedTheme =
      theme === "system"
        ? matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
    document.documentElement.dataset.font = font;
    document.documentElement.lang = appLanguage;
  }, [theme, language, font, appLanguage]);
  useEffect(() => {
    if (!detail && !mediaViewer) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverscroll =
      document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehavior =
        previousHtmlOverscroll;
    };
  }, [detail, mediaViewer]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  const closeDetail = useCallback(() => {
    localStorage.removeItem(detailStateKey);
    updateDetailUrl(null);
    setDetail(null);
    setDetailCollectionId(null);
  }, []);
  const openDetail = useCallback(
    (post: Post, collection?: Collection) => {
      const collectionId = collection?.id ?? active?.id ?? null;
      if (collectionId) setDetailCollectionId(collectionId);
      const currentParams = new URLSearchParams(window.location.search);
      const currentPostId = currentParams.get(detailUrlParam);
      if (
        currentPostId !== post.id ||
        currentParams.has("photo") ||
        currentParams.has("movie")
      )
        updateDetailUrl(post.id, "push");
      setDetail(post);
    },
    [active?.id],
  );
  const select = (collection: Collection) => {
    setActiveId(collection.id);
    setActiveAudienceType(null);
    setView("timeline");
    closeDetail();
    setQuery("");
    setSearchDraft("");
    setAdvancedSearchOpen(false);
    setDrawer(false);
    scrollPageTop();
  };
  const toggleBookmark = useCallback(
    (post: Post) => {
      const saved = bookmarks.includes(post.id);
      setBookmarks(
        saved
          ? bookmarks.filter((x) => x !== post.id)
          : [...bookmarks, post.id],
      );
      setToast(saved ? copy.toast.bookmarkRemoved : copy.toast.bookmarkSaved);
    },
    [bookmarks, copy.toast],
  );
  const copyToClipboard = useCallback(
    async (value: string, successMessage: string) => {
      setToast(
        (await writeClipboard(value))
          ? successMessage
          : copy.postMenu.copyFailed,
      );
    },
    [copy.postMenu.copyFailed],
  );
  const updateProfile = useCallback(
    (collection: Collection, profile: Profile) => {
      try {
        setCollections((prev) =>
          prev.map((item) => {
            if (item.id !== collection.id) return item;
            const displayName = profile.displayName?.trim();
            return {
              ...item,
              title: displayName || item.title,
              query:
                displayName && item.query === item.title
                  ? displayName
                  : item.query,
              accountProfile: {
                ...(item.accountProfile || {}),
                ...profile,
                displayName: displayName || profile.displayName,
              },
            };
          }),
        );
        setToast(copy.toast.profilePhotoUpdated);
      } catch {
        setToast(copy.toast.profilePhotoFailed);
      }
    },
    [copy.toast.profilePhotoFailed, copy.toast.profilePhotoUpdated],
  );
  const addManualPost = useCallback(
    (collection: Collection, draft: ManualPostDraft) => {
      const post = createManualPost(collection, draft);
      setCollections((prev) =>
        prev.map((item) =>
          item.id === collection.id
            ? {
                ...item,
                posts: [post, ...item.posts].sort(
                  (a, b) =>
                    dateTimestamp(b.createdAt) - dateTimestamp(a.createdAt),
                ),
              }
            : item,
        ),
      );
      setAddingPostCollection(null);
      setToast(copy.toast.postAdded);
    },
    [copy.toast.postAdded],
  );
  const exportCollectionCsv = useCallback(
    (collection: Collection) => {
      downloadTextFile(
        `${safeFileName(collectionDisplayTitle(collection))}-${collection.dataKind === "audience" ? "users" : "xporter"}.csv`,
        collection.dataKind === "audience"
          ? collectionToAudienceCsv(collection)
          : collectionToXporterCsv(collection),
      );
      setToast(copy.toast.csvExported);
    },
    [copy.toast.csvExported],
  );
  const saveCollectionSource = useCallback(
    async (collection: Collection, sourceText: string, reset = false) => {
      const file = new File([sourceText], sourceFileName(collection), {
        type:
          collection.sourceFormat === "XML"
            ? "text/xml"
            : collection.sourceFormat === "JSON"
              ? "application/json"
              : "text/csv",
      });
      const result = await importText(sourceText, file.name);
      const parsed = result.collection;
      const nextPosts = parsed.posts;
      const keepSourceText =
        sourceText.length <= storedSourceTextLimit &&
        nextPosts.length <= largeCollectionPostLimit &&
        (parsed.people?.length || 0) <= largeCollectionPostLimit;
      setCollections((prev) =>
        prev.map((item) =>
          item.id === collection.id
            ? {
                ...item,
                posts: keepSourceText
                  ? nextPosts
                  : nextPosts.map(({ raw, ...post }) => post),
                dataKind: parsed.dataKind ?? item.dataKind,
                audienceType: parsed.audienceType ?? item.audienceType,
                audienceOwner: parsed.audienceOwner ?? item.audienceOwner,
                people: parsed.people ?? item.people,
                accountProfile: parsed.accountProfile
                  ? { ...(item.accountProfile || {}), ...parsed.accountProfile }
                  : item.accountProfile,
                sourceFormat: parsed.sourceFormat,
                sourceText: keepSourceText ? sourceText : undefined,
                originalSourceText: keepSourceText
                  ? (item.originalSourceText ??
                    item.sourceText ??
                    (item.dataKind === "audience"
                      ? collectionToAudienceCsv(item)
                      : collectionToXporterCsv(item)))
                  : undefined,
                sourcePeriod: parsed.sourcePeriod,
              }
            : item,
        ),
      );
      const validPostIds = new Set(nextPosts.map((post) => post.id));
      if (
        detailCollectionId === collection.id &&
        detail &&
        !validPostIds.has(detail.id)
      )
        closeDetail();
      setMediaViewer((prev) =>
        prev &&
        prev.collection?.id === collection.id &&
        !validPostIds.has(prev.post.id)
          ? null
          : prev,
      );
      setToast(reset ? copy.sourceEditor.resetDone : copy.sourceEditor.saved);
    },
    [
      closeDetail,
      copy.sourceEditor.resetDone,
      copy.sourceEditor.saved,
      detail,
      detailCollectionId,
    ],
  );
  const startRenameCollection = useCallback((collection: Collection) => {
    setRenamingCollection(collection);
    setRenameDraft(collectionDisplayTitle(collection));
  }, []);
  const saveRenameCollection = useCallback(() => {
    if (!renamingCollection) return;
    const title = renameDraft.trim();
    if (title && title !== renamingCollection.title) {
      setCollections((prev) =>
        prev.map((item) =>
          item.id === renamingCollection.id
            ? {
                ...item,
                title,
                query:
                  item.type === "account" && item.query === item.title
                    ? title
                    : item.query,
                accountProfile:
                  item.type === "account"
                    ? { ...(item.accountProfile || {}), displayName: title }
                    : item.accountProfile,
              }
            : item,
        ),
      );
    }
    setRenamingCollection(null);
    setRenameDraft("");
  }, [renameDraft, renamingCollection]);
  const deleteCollection = useCallback(() => {
    if (!deletingCollection) return;
    const deletedPostIds = new Set(
      deletingCollection.posts.map((post) => post.id),
    );
    const nextCollections = collections.filter(
      (item) => item.id !== deletingCollection.id,
    );
    setCollections(nextCollections);
    if (active?.id === deletingCollection.id) {
      const nextActive = nextCollections[0];
      setActiveId(nextActive?.id ?? null);
      if (!nextActive && view === "timeline") setView("collections");
    }
    if (infoCollectionId === deletingCollection.id) setInfoCollectionId("");
    setBookmarks((prev) => prev.filter((id) => !deletedPostIds.has(id)));
    closeDetail();
    setMediaViewer(null);
    setDeletingCollection(null);
    setToast(copy.toast.collectionDeleted);
  }, [
    active?.id,
    closeDetail,
    collections,
    copy.toast.collectionDeleted,
    deletingCollection,
    infoCollectionId,
    view,
  ]);
  const runBeginImport = async (
    files: File[],
    choice?: CollectionType,
    title?: string,
    targetCollectionId?: string,
    audienceType?: AudienceType,
    audienceOwner?: string,
    options?: { stayOnView?: boolean },
  ) => {
    const indexedFiles = files
      .map((file, index) => ({ file, index }))
      .sort(
        (a, b) =>
          importFileTimestamp(a.file) - importFileTimestamp(b.file) ||
          a.index - b.index,
      );
    const orderedFiles = indexedFiles.map((entry) => entry.file);
    const results = await Promise.all(orderedFiles.map(importFile));
    const firstCollection = results[0]?.collection;
    if (!firstCollection) throw new Error(copy.import.failure);
    const importedCollections = results.map((result, index) => {
      const collection = result.collection;
      const capturedAt = importFileTimestamp(orderedFiles[index]);
      const accountProfile = collection.accountProfile
        ? {
            ...collection.accountProfile,
            ...(collection.accountProfile.avatarUrl &&
            collection.accountProfile.avatarUrlCapturedAt === undefined
              ? { avatarUrlCapturedAt: capturedAt }
              : {}),
          }
        : undefined;
      return collection.dataKind === "audience"
        ? {
            ...collection,
            accountProfile,
            people: withAudienceImageTimestamp(
              collection.people || [],
              capturedAt,
            ),
          }
        : {
            ...collection,
            accountProfile,
            posts: collection.posts.map((post) =>
              post.authorAvatarUrl &&
              post.authorAvatarUrlCapturedAt === undefined
                ? { ...post, authorAvatarUrlCapturedAt: capturedAt }
                : post,
            ),
          };
    });
    const isAudience = firstCollection.dataKind === "audience";
    if (
      importedCollections.some(
        (collection) => (collection.dataKind === "audience") !== isAudience,
      )
    )
      throw new Error(copy.import.mixedTypesError);
    if (isAudience) {
      const chosenAudienceOwner = (
        audienceOwner ||
        firstCollection.audienceOwner ||
        ""
      )
        .trim()
        .replace(/^@/, "");
      if (!chosenAudienceOwner)
        throw new Error(copy.import.audienceOwnerMissing);
      const normalizedOwner = chosenAudienceOwner.toLocaleLowerCase();
      if (
        importedCollections.some(
          (collection) =>
            collection.audienceOwner &&
            collection.audienceOwner.replace(/^@/, "").toLocaleLowerCase() !==
              normalizedOwner,
        )
      )
        throw new Error(copy.import.audienceOwnerMismatch);
      // Audience exports are snapshots. When several files of the same list type
      // are selected, keep only the newest export instead of accumulating users.
      const latestAudienceByType = new Map<
        AudienceType,
        { collection: Collection; file: File; index: number }
      >();
      importedCollections.forEach((collection, index) => {
        const type = collection.audienceType || audienceType;
        if (type)
          latestAudienceByType.set(type, {
            collection,
            file: orderedFiles[index],
            index,
          });
      });
      const currentCollections = collectionsRef.current;
      const savedAccountAudienceUsers = currentCollections
        .filter(
          (collection) =>
            collection.dataKind !== "audience" &&
            collection.type === "account" &&
            collectionAccountHandles(collection).includes(normalizedOwner),
        )
        .flatMap((collection) =>
          Object.values(collection.audiences || {}).map((users) =>
            withAudienceImageTimestamp(
              users,
              Date.parse(collection.importedAt) || 0,
            ),
          ),
        );
      const savedStandaloneAudienceUsers = currentCollections
        .filter(
          (collection) =>
            collection.dataKind === "audience" &&
            collection.audienceOwner?.replace(/^@/, "").toLocaleLowerCase() ===
              normalizedOwner,
        )
        .sort((a, b) => (a.importedAt || "").localeCompare(b.importedAt || ""))
        .map((collection) =>
          withAudienceImageTimestamp(
            collection.people || [],
            importFileTimestampFromName(collection.sourceName) ??
              (Date.parse(collection.importedAt) || 0),
          ),
        );
      const savedAvatarHistory = [
        ...savedAccountAudienceUsers,
        ...savedStandaloneAudienceUsers,
      ];
      const selectedTarget = targetCollectionId
        ? currentCollections.find((collection) => collection.id === targetCollectionId)
        : undefined;
      if (targetCollectionId && !selectedTarget)
        throw new Error(copy.import.targetMissing);
      const accountCollection =
        selectedTarget?.dataKind !== "audience" &&
        selectedTarget?.type === "account"
          ? selectedTarget
          : undefined;
      if (
        accountCollection &&
        !collectionAccountHandles(accountCollection).includes(normalizedOwner)
      )
        throw new Error(copy.import.accountMismatch);
      if (
        selectedTarget?.dataKind === "audience" &&
        selectedTarget.audienceOwner?.replace(/^@/, "").toLocaleLowerCase() !==
          normalizedOwner
      )
        throw new Error(copy.import.audienceOwnerMismatch);
      if (
        selectedTarget &&
        !accountCollection &&
        selectedTarget.dataKind !== "audience"
      )
        throw new Error(copy.import.mixedTypesError);
      if (accountCollection) {
        const importedTypes = [...latestAudienceByType.keys()];
        if (!importedTypes.length)
          throw new Error(copy.import.audienceTypeMissing);
        const relatedLists = currentCollections.filter(
          (collection) =>
            collection.dataKind === "audience" &&
            collection.audienceOwner?.replace(/^@/, "").toLocaleLowerCase() ===
              normalizedOwner,
        );
        const nextAudiences: NonNullable<Collection["audiences"]> = {
          ...(accountCollection.audiences || {}),
        };
        for (const list of relatedLists) {
          // Migrate old standalone lists only when this import does not replace
          // that type; otherwise stale users could reappear in the snapshot.
          if (list.audienceType && !latestAudienceByType.has(list.audienceType))
            nextAudiences[list.audienceType] = mergeAudienceUsers(
              nextAudiences[list.audienceType] || [],
              list.people || [],
            );
        }
        for (const [type, latest] of latestAudienceByType) {
          const importedHistory = importedCollections
            .filter(
              (collection) =>
                (collection.audienceType || audienceType) === type,
            )
            .map((collection) => collection.people || []);
          nextAudiences[type] = audienceSnapshotWithLatestAvatars(
            latest.collection.people || [],
            importFileTimestamp(latest.file),
            ...savedAvatarHistory,
            ...importedHistory,
          );
        }
        const nowTs = Date.now();
        const updatedProfile = {
          ...(accountCollection.accountProfile || {}),
          ...(latestAudienceByType.has("following")
            ? {
                followingCount: nextAudiences.following?.length || 0,
                followingUpdatedAt: nowTs,
              }
            : {}),
          ...(latestAudienceByType.has("followers")
            ? {
                followersCount: nextAudiences.followers?.length || 0,
                followersUpdatedAt: nowTs,
              }
            : {}),
        };
        const updatedAccount = {
          ...accountCollection,
          audiences: nextAudiences,
          accountProfile: updatedProfile,
        };
        const relatedIds = new Set(
          relatedLists.map((collection) => collection.id),
        );
        const nextCollections = currentCollections
          .map((collection) =>
            collection.id === accountCollection.id
              ? updatedAccount
              : collection,
          )
          .filter((collection) => !relatedIds.has(collection.id));
        collectionsRef.current = nextCollections;
        setCollections(nextCollections);
        if (!options?.stayOnView) {
          setActiveId(accountCollection.id);
          setView("timeline");
          scrollPageTop();
        }
        const totalUsers = importedTypes.reduce(
          (sum, type) => sum + (nextAudiences[type]?.length || 0),
          0,
        );
        setToast(
          `${accountCollection.accountProfile?.displayName || accountCollection.title} · ${numberText(totalUsers, locale)} ${copy.import.audienceUsers}`,
        );
        return;
      }
      const detectedTypes = [
        ...new Set(
          importedCollections
            .map((collection) => collection.audienceType)
            .filter((value): value is AudienceType => !!value),
        ),
      ];
      if (detectedTypes.length > 1) {
        if (selectedTarget?.dataKind === "audience")
          throw new Error(copy.import.audienceTypeMismatch);
        for (const type of detectedTypes) {
          const latest = latestAudienceByType.get(type);
          const groupFiles = orderedFiles.filter(
            (_, index) => importedCollections[index].audienceType === type,
          );
          if (!groupFiles.length) continue;
          await runBeginImport(
            groupFiles,
            "account",
            undefined,
            undefined,
            type,
            chosenAudienceOwner,
            options,
          );
        }
        return;
      }
      const chosenAudienceType = audienceType || firstCollection.audienceType;
      if (!chosenAudienceType) throw new Error(copy.import.audienceTypeMissing);
      if (
        importedCollections.some(
          (collection) =>
            collection.audienceType &&
            collection.audienceType !== chosenAudienceType,
        )
      )
        throw new Error(copy.import.audienceTypeMismatch);
      if (
        importedCollections.some(
          (collection) =>
            collection.audienceOwner &&
            collection.audienceOwner.replace(/^@/, "").toLocaleLowerCase() !==
              normalizedOwner,
        )
      )
        throw new Error(copy.import.audienceOwnerMismatch);
      const prepared = importedCollections.map((collection) => ({
        ...collection,
        audienceType: chosenAudienceType,
        audienceOwner: chosenAudienceOwner,
      }));
      const mergeError = importMergeError(prepared);
      if (mergeError) throw new Error(copy.import[mergeError]);
      const targetCollection = targetCollectionId
        ? collectionsRef.current.find(
            (collection) => collection.id === targetCollectionId,
          )
        : undefined;
      if (targetCollectionId && !targetCollection)
        throw new Error(copy.import.targetMissing);
      if (targetCollection) {
        const targetMergeError =
          targetCollection.dataKind === "audience"
            ? importMergeError([targetCollection, ...prepared])
            : "mixedTypesError";
        if (targetMergeError) throw new Error(copy.import[targetMergeError]);
      }
      const latestImport = latestAudienceByType.get(chosenAudienceType);
      if (!latestImport) throw new Error(copy.import.audienceTypeMissing);
      const importedHistory = importedCollections
        .filter(
          (collection) =>
            (collection.audienceType || audienceType) === chosenAudienceType,
        )
        .map((collection) => collection.people || []);
      const users = audienceSnapshotWithLatestAvatars(
        latestImport.collection.people || [],
        importFileTimestamp(latestImport.file),
        ...savedAvatarHistory,
        targetCollection?.people || [],
        ...importedHistory,
      );
      const labels = {
        followers: copy.import.audienceFollowers,
        following: copy.import.audienceFollowing,
        verified_followers: copy.import.audienceVerifiedFollowers,
      };
      const linkedProfile =
        targetCollection?.accountProfile || firstCollection.accountProfile;
      const accountLabel =
        linkedProfile?.displayName || `@${chosenAudienceOwner}`;
      const collectionBase: Collection = {
        ...(targetCollection || firstCollection),
        type: "account",
        dataKind: "audience",
        audienceType: chosenAudienceType,
        audienceOwner: chosenAudienceOwner,
        people: users,
        posts: [],
        query: chosenAudienceOwner,
        title:
          title?.trim() ||
          targetCollection?.title ||
          `${accountLabel} · ${labels[chosenAudienceType]}`,
        accountProfile: linkedProfile,
        sourceName: [
          ...(targetCollection?.sourceName
            ? [targetCollection.sourceName]
            : []),
          latestImport.file.name,
        ].join(", "),
        sourceFormat:
          !targetCollection && !/\.(xlsx|xls)$/i.test(latestImport.file.name)
            ? latestImport.collection.sourceFormat
            : "CSV",
        importedAt: new Date().toISOString(),
      };
      const sourceText =
        !targetCollection && !/\.(xlsx|xls)$/i.test(latestImport.file.name)
          ? await latestImport.file.text()
          : collectionToAudienceCsv(collectionBase);
      const collection = collectionWithStoredSource(collectionBase, sourceText);
      const nextCollections = targetCollection
        ? collectionsRef.current.map((item) =>
            item.id === targetCollection.id ? collection : item,
          )
        : [collection, ...collectionsRef.current];
      collectionsRef.current = nextCollections;
      setCollections(nextCollections);
      if (!options?.stayOnView) {
        setActiveId(collection.id);
        setView("timeline");
        scrollPageTop();
      }
      const warnings =
        latestImport.index >= 0
          ? results[latestImport.index].warnings.length
          : 0;
      setToast(
        `${numberText(collection.people?.length || 0, locale)} ${copy.import.audienceUsers}${warnings ? ` · ${warnings} ${copy.import.warningCount}` : ""}`,
      );
      return;
    }
    const mergeError = importMergeError(importedCollections);
    if (mergeError) throw new Error(copy.import[mergeError]);
    if (!firstCollection)
      throw new Error("読み込むファイルを選択してください。");
    const chosenType = choice ?? firstCollection.type;
    const targetCollection = targetCollectionId
      ? collectionsRef.current.find(
          (collection) => collection.id === targetCollectionId,
        )
      : undefined;
    if (targetCollectionId && !targetCollection)
      throw new Error(copy.import.targetMissing);
    const targetMergeError = targetCollection
      ? importMergeError([targetCollection, ...importedCollections])
      : null;
    if (
      targetCollection &&
      (targetCollection.type !== chosenType || targetMergeError)
    ) {
      throw new Error(
        copy.import[
          targetCollection.type !== chosenType
            ? "mixedTypesError"
            : targetMergeError!
        ],
      );
    }
    const postsByKey = new Map<string, Post>();
    const avatarByHandle = new Map<
      string,
      Array<{ url: string; capturedAt: number }>
    >();
    const rememberAvatar = (
      username: string | undefined,
      avatarUrl: string | undefined,
      capturedAt: number,
    ) => {
      const handle = normalizeHandle(username);
      const url = avatarUrl?.trim();
      if (handle && url && !/default_profile|defaultProfileIcon/i.test(url)) {
        avatarByHandle.set(handle, [
          ...(avatarByHandle.get(handle) || []),
          { url, capturedAt },
        ]);
      }
    };
    const rememberProfileAvatars = (
      profile: Profile | undefined,
      capturedAt: number,
    ) => {
      if (!profile) return;
      rememberAvatar(
        profile.username,
        profile.avatarUrl,
        profile.avatarUrlCapturedAt ?? capturedAt,
      );
      for (const candidate of profile.avatarUrlFallbacks || [])
        rememberAvatar(
          profile.username,
          typeof candidate === "string" ? candidate : candidate.url,
          typeof candidate === "string" ? capturedAt : candidate.capturedAt,
        );
    };
    const rememberPostAvatars = (post: Post, capturedAt: number) => {
      rememberAvatar(
        post.username,
        post.authorAvatarUrl,
        post.authorAvatarUrlCapturedAt ?? capturedAt,
      );
      for (const candidate of post.authorAvatarUrlFallbacks || [])
        rememberAvatar(
          post.username,
          typeof candidate === "string" ? candidate : candidate.url,
          typeof candidate === "string" ? capturedAt : candidate.capturedAt,
        );
    };
    const targetAvatarTimestamp = targetCollection
      ? (importFileTimestampFromName(targetCollection.sourceName) ??
        (Date.parse(targetCollection.importedAt) || 0))
      : 0;
    for (const post of [...(targetCollection?.posts || [])].sort(
      (a, b) => dateTimestamp(a.createdAt) - dateTimestamp(b.createdAt),
    )) {
      rememberPostAvatars(post, targetAvatarTimestamp);
      postsByKey.set(postImportMergeKey(post), post);
    }
    rememberProfileAvatars(
      targetCollection?.accountProfile,
      targetAvatarTimestamp,
    );
    for (const [importIndex, imported] of importedCollections.entries()) {
      const importedAvatarTimestamp = importFileTimestamp(
        orderedFiles[importIndex],
      );
      const sourceFileName = orderedFiles[importIndex].name.trim();
      for (const post of [...imported.posts].sort(
        (a, b) => dateTimestamp(a.createdAt) - dateTimestamp(b.createdAt),
      )) {
        rememberPostAvatars(post, importedAvatarTimestamp);
        const key = postImportMergeKey(post);
        const existing = postsByKey.get(key);
        const taggedSourceNames = sourceFileName
          ? [
              ...new Set([
                ...(existing?.sourceNames || []),
                ...(post.sourceNames || []),
                sourceFileName,
              ]),
            ]
          : existing?.sourceNames || post.sourceNames;
        if (!existing)
          postsByKey.set(key, {
            ...post,
            ...(taggedSourceNames?.length
              ? { sourceNames: taggedSourceNames }
              : {}),
          });
        else {
          const merged = Object.fromEntries(
            Object.entries(post).filter(
              ([, value]) => value !== undefined && value !== "",
            ),
          );
          postsByKey.set(key, {
            ...existing,
            ...merged,
            ...(taggedSourceNames?.length
              ? { sourceNames: taggedSourceNames }
              : {}),
            raw: { ...existing.raw, ...post.raw },
          });
        }
      }
      rememberProfileAvatars(imported.accountProfile, importedAvatarTimestamp);
    }
    const latestAvatarCandidates = (username?: string) => {
      const candidates = (
        avatarByHandle.get(normalizeHandle(username)) || []
      ).sort((a, b) => b.capturedAt - a.capturedAt);
      const seen = new Set<string>();
      return candidates
        .filter((candidate) => {
          if (seen.has(candidate.url)) return false;
          seen.add(candidate.url);
          return true;
        })
        .slice(0, 6);
    };
    const posts = [...postsByKey.values()]
      .map((post) => {
        const avatarCandidates = latestAvatarCandidates(post.username);
        return avatarCandidates.length
          ? {
              ...post,
              authorAvatarUrl: avatarCandidates[0].url,
              authorAvatarUrlCapturedAt: avatarCandidates[0].capturedAt,
              authorAvatarUrlFallbacks: avatarCandidates
                .slice(1)
                .map((candidate) => ({
                  url: candidate.url,
                  capturedAt: candidate.capturedAt,
                })),
            }
          : post;
      })
      .sort((a, b) => dateTimestamp(b.createdAt) - dateTimestamp(a.createdAt));
    const allCollections = [
      ...importedCollections,
      ...(targetCollection ? [targetCollection] : []),
    ];
    const usernames = new Set(
      allCollections
        .map((collection) =>
          normalizeHandle(collection.accountProfile?.username),
        )
        .filter(Boolean),
    );
    const baseProfile =
      targetCollection?.accountProfile || firstCollection.accountProfile;
    const latestProfile = importedCollections
      .map((collection) => collection.accountProfile)
      .filter((profile): profile is Profile => !!profile)
      .at(-1);
    const profileBase = baseProfile || latestProfile;
    const latestPostTs = posts[0] ? dateTimestamp(posts[0].createdAt) : 0;
    const filteredLatestProfile = latestProfile
      ? (Object.fromEntries(
          Object.entries(latestProfile).filter(([key, value]) => {
            if (value === undefined || value === "") return false;
            if (
              key === "followingCount" &&
              targetCollection?.audiences?.following &&
              profileBase?.followingUpdatedAt &&
              latestPostTs <= profileBase.followingUpdatedAt
            )
              return false;
            if (
              key === "followersCount" &&
              targetCollection?.audiences?.followers &&
              profileBase?.followersUpdatedAt &&
              latestPostTs <= profileBase.followersUpdatedAt
            )
              return false;
            return true;
          }),
        ) as Profile)
      : {};
    const profileData = profileBase
      ? {
          ...profileBase,
          ...filteredLatestProfile,
        }
      : undefined;
    const profileImages = latestAvatarCandidates(profileData?.username);
    const accountProfile =
      chosenType === "account" && usernames.size <= 1 && profileData
        ? {
            ...profileData,
            ...(profileImages.length
              ? {
                  avatarUrl: profileImages[0].url,
                  avatarUrlCapturedAt: profileImages[0].capturedAt,
                  avatarUrlFallbacks: profileImages
                    .slice(1)
                    .map((candidate) => ({
                      url: candidate.url,
                      capturedAt: candidate.capturedAt,
                    })),
                }
              : {}),
            displayName:
              title?.trim() ||
              latestProfile?.displayName ||
              profileData.displayName ||
              targetCollection?.title,
          }
        : chosenType === "account" && usernames.size <= 1
          ? profileData
          : undefined;
    const chosenTitle =
      title?.trim() ||
      (chosenType === "account" ? accountProfile?.displayName : "") ||
      targetCollection?.title ||
      firstCollection.title;
    const latestAccountDisplayName =
      chosenType === "account" ? accountProfile?.displayName?.trim() : "";
    const latestAccountHandle =
      chosenType === "account" ? normalizeHandle(accountProfile?.username) : "";
    const updatedPosts =
      latestAccountDisplayName && latestAccountHandle
        ? posts.map((post) =>
            post.type !== "repost" &&
            normalizeHandle(post.username) === latestAccountHandle
              ? { ...post, authorName: latestAccountDisplayName }
              : post,
          )
        : posts;
    const keywordIdentity = collectionKeywordIdentity(
      targetCollection || firstCollection,
    );
    const collectionBase: Collection = {
      ...(targetCollection || firstCollection),
      type: chosenType,
      title: chosenTitle,
      query:
        chosenType === "account"
          ? accountProfile?.username || chosenTitle
          : targetCollection?.query ||
            firstCollection.query ||
            keywordIdentity ||
            chosenTitle,
      posts: updatedPosts,
      accountProfile: accountProfile
        ? { ...accountProfile, displayName: chosenTitle }
        : undefined,
      sourceName: [
        ...new Set(
          [
            ...(targetCollection?.sourceName
              ? targetCollection.sourceName
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
              : []),
            ...orderedFiles.map((file) => file.name.trim()).filter(Boolean),
          ],
        ),
      ].join(", "),
      sourceFormat:
        !targetCollection &&
        orderedFiles.length === 1 &&
        !/\.(xlsx|xls)$/i.test(orderedFiles[0].name)
          ? firstCollection.sourceFormat
          : "CSV",
      importedAt: new Date().toISOString(),
    };
    const sourceText =
      !targetCollection &&
      orderedFiles.length === 1 &&
      !/\.(xlsx|xls)$/i.test(orderedFiles[0].name)
        ? await orderedFiles[0].text()
        : collectionToXporterCsv(collectionBase);
    const collection = collectionWithStoredSource(collectionBase, sourceText);
    const nextCollections = targetCollection
      ? collectionsRef.current.map((item) =>
          item.id === targetCollection.id ? collection : item,
        )
      : [collection, ...collectionsRef.current];
    collectionsRef.current = nextCollections;
    setCollections(nextCollections);
    if (!options?.stayOnView) {
      setActiveId(collection.id);
      setView("timeline");
      scrollPageTop();
    }
    const warnings = results.reduce(
      (total, result) => total + result.warnings.length,
      0,
    );
    setToast(copy.toast.importDone(collection.posts.length, warnings, locale));
  };
  const beginImport = (
    ...args: Parameters<typeof runBeginImport>
  ): Promise<void> => {
    const queued = importQueueRef.current.then(() => runBeginImport(...args));
    importQueueRef.current = queued.catch(() => {});
    return queued;
  };
  const removeSourceFromCollection = (
    target: Collection,
    sourceFileName: string,
  ) => {
    const removedIds = new Set<string>();
    const nextPosts: Post[] = [];
    for (const post of target.posts) {
      if (!post.sourceNames?.includes(sourceFileName)) {
        nextPosts.push(post);
        continue;
      }
      const remaining = post.sourceNames.filter(
        (name) => name !== sourceFileName,
      );
      if (remaining.length > 0) {
        nextPosts.push({ ...post, sourceNames: remaining });
      } else {
        removedIds.add(post.id);
      }
    }
    const nextSourceNames = [
      ...new Set(
        target.sourceName
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s && s !== sourceFileName),
      ),
    ];
    const updated: Collection = {
      ...target,
      posts: nextPosts,
      sourceName: nextSourceNames.join(", "),
      sourceText: undefined,
      originalSourceText: undefined,
    };
    setCollections((prev) =>
      prev.map((item) => (item.id === target.id ? updated : item)),
    );
    if (removedIds.size > 0) {
      setBookmarks((prev) => prev.filter((id) => !removedIds.has(id)));
      if (detail && removedIds.has(detail.id)) closeDetail();
    }
    const isJa = appLanguage === "ja";
    setToast(
      isJa
        ? `「${sourceFileName}」のデータを削除しました（${removedIds.size.toLocaleString()}件削除）`
        : `Removed data from "${sourceFileName}" (${removedIds.size.toLocaleString()} deleted)`,
    );
  };
  const twtoruAutoSyncedRef = useRef(false);
  useEffect(() => {
    if (
      twtoruAutoSyncedRef.current ||
      !collectionsStorageReady ||
      !collections.length
    ) {
      return;
    }
    twtoruAutoSyncedRef.current = true;
    const apiBase = "http://127.0.0.1:8092";
    const importedOutputsKey = "x-archive-twtoru-imported";
    const importedHistoryIdsKey = "x-archive-twtoru-imported-ids";
    const syncVersionKey = "x-archive-twtoru-sync-version";
    if (load<number>(syncVersionKey, 0) < 3) {
      saveJson(importedOutputsKey, {});
      saveJson(importedHistoryIdsKey, []);
      saveJson(syncVersionKey, 3);
      window.dispatchEvent(new CustomEvent("twview-twtoru-imported"));
    }
    const normalizeKey = (p: string) =>
      p.trim().replaceAll("\\", "/").toLowerCase();
    const hasFollowDelta = (logs?: string[]) =>
      Array.isArray(logs) &&
      logs.some((line) =>
        /\+[1-9]\d*件\s*\/\s*-\d+件|\+\d+件\s*\/\s*-[1-9]\d*件/.test(line),
      );
    void (async () => {
      try {
        const res = await fetch(`${apiBase}/api/history`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const history = (await res.json()) as Array<{
          id?: string;
          status?: string;
          mode?: string;
          relation?: string;
          query?: string;
          output?: string;
          count?: number;
          logs?: string[];
          target_collection_id?: string;
        }>;
        if (!Array.isArray(history) || !history.length) return;
        const imported = load<Record<string, number>>(importedOutputsKey, {});
        const importedIds = new Set(
          load<string[]>(importedHistoryIdsKey, []),
        );
        const seenOutputs = new Set<string>();
        for (const item of history) {
          if (item.status !== "done" || !item.output) continue;
          const key = normalizeKey(item.output);
          if (seenOutputs.has(key)) continue;
          seenOutputs.add(key);
          const normalizedQuery = normalizeHandle(item.query);
          const currentCollections = collectionsRef.current;
          const targetById = item.target_collection_id
            ? currentCollections.find(
                (c) => c.id === item.target_collection_id,
              )
            : undefined;
          const target =
            targetById ||
            ((item.mode === "account" || item.mode === "follow") &&
            normalizedQuery
              ? currentCollections.find(
                  (c) =>
                    c.type === "account" &&
                    c.dataKind !== "audience" &&
                    normalizeHandle(c.accountProfile?.username || c.query) ===
                      normalizedQuery,
                )
              : undefined);
          if (!target) continue;
          const entryId = item.id || "";
          const followChanged =
            item.mode === "follow" &&
            hasFollowDelta(item.logs) &&
            (!entryId || !importedIds.has(entryId));
          const followCountMismatch =
            item.mode === "follow" &&
            typeof item.count === "number" &&
            (item.relation === "followers"
              ? target.audiences?.followers?.length !== item.count ||
                target.accountProfile?.followersCount !== item.count
              : target.audiences?.following?.length !== item.count ||
                target.accountProfile?.followingCount !== item.count);
          const postsCountShort =
            item.mode === "account" &&
            typeof item.count === "number" &&
            target.posts.length < item.count;
          if (
            !followChanged &&
            !followCountMismatch &&
            !postsCountShort &&
            key in imported
          ) {
            const saved = imported[key];
            if (
              typeof item.count === "number" &&
              saved >= 0 &&
              saved === item.count
            )
              continue;
            if (typeof item.count !== "number" && saved >= 0) continue;
          }
          const fileRes = await fetch(
            `${apiBase}/api/output-file?path=${encodeURIComponent(item.output)}&_t=${Date.now()}`,
            { cache: "no-store" },
          );
          if (!fileRes.ok) continue;
          const text = await fileRes.text();
          const lineCount = text.split(/\r?\n/).filter(Boolean).length;
          const fileName = item.output.split(/[/\\]/).pop() || "twtoru.jsonl";
          const file = new File([text], fileName, {
            type: "application/x-ndjson",
          });
          if (item.mode === "follow") {
            const owner =
              (item.query || "").trim().replace(/^@/, "") ||
              target.accountProfile?.username?.trim().replace(/^@/, "") ||
              "";
            await beginImport(
              [file],
              "account",
              owner ? `@${owner}` : undefined,
              target.id,
              item.relation === "followers" ? "followers" : "following",
              owner,
              { stayOnView: true },
            );
          } else if (item.mode === "search") {
            await beginImport(
              [file],
              target.type,
              (item.query || "").trim() || undefined,
              target.id,
              undefined,
              undefined,
              { stayOnView: true },
            );
          } else {
            await beginImport(
              [file],
              target.type,
              undefined,
              target.id,
              undefined,
              undefined,
              { stayOnView: true },
            );
          }
          imported[key] =
            typeof item.count === "number" ? item.count : lineCount;
          saveJson(importedOutputsKey, imported);
          if (entryId) {
            importedIds.add(entryId);
            saveJson(importedHistoryIdsKey, [...importedIds].slice(-100));
          }
          window.dispatchEvent(new CustomEvent("twview-twtoru-imported"));
        }
      } catch {
        // twtoru not running — ignore silently
      }
    })();
  }, [collectionsStorageReady, collections]);
  const nav = (target: View) => {
    closeDetail();
    setMediaViewer(null);
    setActiveAudienceType(null);
    setView(target);
    setDrawer(false);
    setSearching(false);
    setAdvancedSearchOpen(false);
    setQuery("");
    setSearchDraft("");
    scrollPageTop();
  };
  const clearBookmarks = () => {
    setBookmarks([]);
    setConfirmingClearBookmarks(false);
    setToast(copy.toast.bookmarksCleared);
  };
  const totalPostCount = useMemo(
    () => collections.reduce((sum, c) => sum + c.posts.length, 0),
    [collections],
  );
  const bookmarkIdSet = useMemo(() => new Set(bookmarks), [bookmarks]);
  const bookmarkedItems = useMemo(() => {
    if (!bookmarkIdSet.size) return [];
    const items: { post: Post; collection: Collection }[] = [];
    for (const collection of collections) {
      for (const post of collection.posts) {
        if (bookmarkIdSet.has(post.id)) items.push({ post, collection });
      }
    }
    return items;
  }, [collections, bookmarkIdSet]);
  const title =
    view === "timeline" && active
      ? collectionDisplayTitle(active)
      : copy.titles[view as Exclude<View, "timeline">];
  const timelineHeader = view === "timeline" && !!active;
  const timelineHeaderTitle = timelineHeader
    ? active.dataKind === "audience"
      ? collectionDisplayTitle(active)
      : active.type === "account"
        ? active.accountProfile?.displayName ||
          active.posts.find((post) => !isUnknownAuthorName(post.authorName))
            ?.authorName ||
          collectionDisplayTitle(active)
        : collectionDisplayTitle(active)
    : title;
  const timelineSubtitle = timelineHeader
    ? activeAudienceType && active.audiences?.[activeAudienceType]
      ? `${copy.postCount(active.posts.length, locale)} · ${numberText(
          activeAudienceType === "following"
            ? (active.accountProfile?.followingCount ??
                active.audiences[activeAudienceType]!.length)
            : activeAudienceType === "followers"
              ? (active.accountProfile?.followersCount ??
                active.audiences[activeAudienceType]!.length)
              : active.audiences[activeAudienceType]!.length,
          locale,
        )} ${copy.import.audienceUsers}`
      : collectionCountLabel(active, copy, locale)
    : undefined;
  const hasSearchableData = totalPostCount > 0;
  const searchableView =
    hasSearchableData &&
    !activeAudienceType &&
    active?.dataKind !== "audience" &&
    (view === "timeline" || view === "bookmarks");
  useEffect(() => {
    if (view === "timeline") scrollPageTop();
  }, [activeAudienceType, view]);
  useEffect(() => {
    const currentParams = new URLSearchParams(window.location.search);
    const currentPostId = currentParams.get(detailUrlParam);
    const currentMediaParam = currentParams.has("movie")
      ? "movie"
      : currentParams.has("photo")
        ? "photo"
        : null;
    if (mediaViewer) {
      const nextPhoto = String(Math.max(0, mediaViewer.index));
      const mediaItems = displayMediaItems(mediaViewer.post.media || []);
      const currentMedia =
        mediaItems[
          Math.min(
            Math.max(mediaViewer.index, 0),
            Math.max(mediaItems.length - 1, 0),
          )
        ];
      const mediaParam: "photo" | "movie" =
        currentMedia && isVideoMedia(currentMedia) ? "movie" : "photo";
      if (
        currentPostId !== mediaViewer.post.id ||
        currentMediaParam !== mediaParam
      )
        updateDetailUrl(
          mediaViewer.post.id,
          "push",
          mediaViewer.index,
          mediaParam,
        );
      else if (currentParams.get(mediaParam) !== nextPhoto)
        updateDetailUrl(
          mediaViewer.post.id,
          "replace",
          mediaViewer.index,
          mediaParam,
        );
      return;
    }
    // 画像詳細だけを閉じた場合は、投稿詳細用のパラメータも残さない。
    if (!detail && currentPostId) updateDetailUrl(null);
    if (!mediaViewer) {
      const currentParams = new URLSearchParams(window.location.search);
      if (detail) {
        if (currentParams.has("photo") || currentParams.has("movie"))
          updateDetailUrl(detail.id);
      } else if (currentPostId) {
        updateDetailUrl(null);
      }
    }
  }, [detail, mediaViewer]);
  useEffect(() => {
    const handleQuotedMediaOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ post?: Post; index?: number }>)
        .detail;
      if (!detail?.post) return;
      setMediaViewer({ post: detail.post, index: detail.index ?? 0 });
    };
    window.addEventListener("twview-open-media", handleQuotedMediaOpen);
    return () =>
      window.removeEventListener("twview-open-media", handleQuotedMediaOpen);
  }, []);
  const closeMediaViewer = () => {
    const compactMediaViewer = window.matchMedia("(max-width: 900px)").matches;
    if (mediaViewer && compactMediaViewer) {
      if (mediaViewer.collection) setActiveId(mediaViewer.collection.id);
      openDetail(mediaViewer.post, mediaViewer.collection ?? active);
    }
    setMediaViewer(null);
  };
  useBodyScrollLock(Boolean(mediaViewer || drawer));
  useDetailScrollbarHidden(Boolean(detail));

  return (
    <div className="app-shell">
      <aside className="desktop-nav">
        <DrawerContent
          collections={collections}
          total={totalPostCount}
          currentView={view}
          copy={copy}
          locale={locale}
          onNav={nav}
          onSelect={select}
          activeId={active?.id}
        />
      </aside>
      <main className="phone-frame">
        {view !== "import" && (
          <Header
            title={timelineHeaderTitle || copy.appName}
            subtitle={timelineSubtitle}
            profile={timelineHeader}
            copy={copy}
            searchable={searchableView}
            searching={searchableView && searching}
            query={searchDraft}
            onMenu={() => setDrawer(true)}
            onBack={() =>
              activeAudienceType
                ? setActiveAudienceType(null)
                : nav("collections")
            }
            onSearch={() => {
              setSearchDraft(query);
              setSearching(true);
            }}
            onQuery={setSearchDraft}
            onSubmitSearch={() => setQuery(searchDraft.trim())}
            onAdvancedSearch={() => setAdvancedSearchOpen(true)}
            onCancel={() => {
              setSearching(false);
              setAdvancedSearchOpen(false);
              setQuery("");
              setSearchDraft("");
              setAdvancedFilters(emptyAdvancedFilters);
            }}
          />
        )}
        {view === "timeline" && active?.dataKind === "audience" && (
          <AudiencePage collection={active} copy={copy} locale={locale} />
        )}
        {view === "timeline" && active && active.dataKind !== "audience" && (
          <AccountCollectionPage
            collection={active}
            copy={copy}
            locale={locale}
            query={query}
            advancedFilters={advancedFilters}
            bookmarks={bookmarks}
            onBookmark={toggleBookmark}
            onDetail={(post) => openDetail(post, active)}
            onMediaOpen={(post, collection, index) =>
              setMediaViewer({ post, collection, index })
            }
            onCopy={copyToClipboard}
            onProfileEdit={updateProfile}
            activeAudienceType={activeAudienceType}
            onAudienceSelect={setActiveAudienceType}
          />
        )}
        {view === "timeline" && !active && (
          <EmptyState copy={copy} onImport={() => nav("import")} />
        )}
        {view === "collections" && (
          <CollectionList
            collections={collections}
            copy={copy}
            locale={locale}
            onSelect={select}
            onRename={startRenameCollection}
            onDelete={setDeletingCollection}
            onImport={() => nav("import")}
          />
        )}
        {view === "bookmarks" && (
          <Bookmarks
            items={bookmarkedItems}
            copy={copy}
            locale={locale}
            query={query}
            bookmarks={bookmarks}
            onBookmark={toggleBookmark}
            onDetail={openDetail}
            onMediaOpen={(post, collection, index) =>
              setMediaViewer({ post, collection, index })
            }
            onCopy={copyToClipboard}
          />
        )}
        {view === "import" && (
          <ImportView
            copy={copy}
            existingCollections={collections}
            onImport={beginImport}
            onBack={active ? () => nav("timeline") : undefined}
            onMenu={() => setDrawer(true)}
          />
        )}
        {view === "fetch" && (
          <TwtoruFetchView
            appLanguage={appLanguage}
            existingCollections={collections}
            onImport={beginImport}
            onToast={setToast}
          />
        )}
        {view === "settings" && (
          <SettingsView
            theme={theme}
            language={language}
            font={font}
            appLanguage={appLanguage}
            copy={copy}
            setTheme={setTheme}
            setLanguage={setLanguage}
            setFont={setFont}
            onClearBookmarks={() => setConfirmingClearBookmarks(true)}
          />
        )}
        {view === "info" && infoCollection && (
          <InfoView
            collections={collections}
            collection={infoCollection}
            copy={copy}
            locale={locale}
            onSelect={setInfoCollectionId}
            onAddPost={setAddingPostCollection}
            onExportCsv={exportCollectionCsv}
            onSaveSource={saveCollectionSource}
            onRemoveSource={removeSourceFromCollection}
          />
        )}
      </main>
      {detail && <div className="detail-scrim" aria-hidden="true" />}
      {detail && (
        <PostDetail
          post={detail}
          collection={detailCollection}
          copy={copy}
          locale={locale}
          bookmarked={bookmarks.includes(detail.id)}
          onBack={closeDetail}
          onBookmark={toggleBookmark}
          onDetail={(post) => openDetail(post, detailCollection)}
          onMediaOpen={(post, index) =>
            setMediaViewer({ post, collection: detailCollection, index })
          }
          onCopy={copyToClipboard}
        />
      )}
      {advancedSearchOpen && (
        <AdvancedSearchDialog
          copy={copy}
          filters={advancedFilters}
          setFilters={setAdvancedFilters}
          onClose={() => setAdvancedSearchOpen(false)}
          onSearch={() => {
            setQuery(searchDraft.trim());
            setAdvancedSearchOpen(false);
          }}
        />
      )}
      {drawer && (
        <>
          <Scrim onClick={() => setDrawer(false)} />
          <aside className="drawer">
            <DrawerContent
              collections={collections}
              total={totalPostCount}
              currentView={view}
              copy={copy}
              locale={locale}
              onNav={nav}
              onSelect={select}
              activeId={active?.id}
            />
          </aside>
        </>
      )}
      {addingPostCollection && (
        <AddPostDialog
          collection={addingPostCollection}
          copy={copy}
          appLanguage={appLanguage}
          onSave={addManualPost}
          onCancel={() => setAddingPostCollection(null)}
        />
      )}
      {renamingCollection && (
        <RenameCollectionDialog
          copy={copy}
          value={renameDraft}
          onChange={setRenameDraft}
          onSave={saveRenameCollection}
          onCancel={() => {
            setRenamingCollection(null);
            setRenameDraft("");
          }}
        />
      )}
      {deletingCollection && (
        <ConfirmDialog
          title={copy.confirm.deleteCollectionTitle}
          body={copy.confirm.deleteCollectionBody(deletingCollection.title)}
          confirmLabel={copy.confirm.deleteAction}
          cancelLabel={copy.confirm.cancelAction}
          onConfirm={deleteCollection}
          onCancel={() => setDeletingCollection(null)}
        />
      )}
      {confirmingClearBookmarks && (
        <ConfirmDialog
          title={copy.confirm.deleteBookmarksTitle}
          body={copy.confirm.deleteBookmarksBody}
          confirmLabel={copy.confirm.deleteAction}
          cancelLabel={copy.confirm.cancelAction}
          onConfirm={clearBookmarks}
          onCancel={() => setConfirmingClearBookmarks(false)}
        />
      )}
      {mediaViewer && (
        <MediaViewer
          state={mediaViewer}
          copy={copy}
          locale={locale}
          bookmarked={bookmarks.includes(mediaViewer.post.id)}
          onClose={closeMediaViewer}
          onBookmark={toggleBookmark}
          onCopy={copyToClipboard}
          onNavigate={(index) =>
            setMediaViewer((prev) => (prev ? { ...prev, index } : prev))
          }
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Header({
  title,
  subtitle,
  profile,
  copy,
  searchable,
  searching,
  query,
  onMenu,
  onBack,
  onSearch,
  onQuery,
  onSubmitSearch,
  onAdvancedSearch,
  onCancel,
}: {
  title: string;
  subtitle?: string;
  profile?: boolean;
  copy: Copy;
  searchable?: boolean;
  searching: boolean;
  query: string;
  onMenu: () => void;
  onBack?: () => void;
  onSearch: () => void;
  onQuery: (v: string) => void;
  onSubmitSearch: () => void;
  onAdvancedSearch: () => void;
  onCancel: () => void;
}) {
  if (searching)
    return (
      <header className="header search-header">
        <button
          className="icon-button"
          onClick={onCancel}
          aria-label={copy.cancel}
        >
          <X size={21} />
        </button>
        <form
          className="search-field"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch();
          }}
        >
          <button type="submit" aria-label={copy.search}>
            <Search size={18} />
          </button>
          <input
            autoFocus
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={`${title}${copy.searchSuffix}`}
          />
        </form>
        <button
          className="icon-button"
          onClick={onAdvancedSearch}
          aria-label={copy.advancedSearch.title}
        >
          <Ellipsis size={20} />
        </button>
      </header>
    );
  const searchButton = searchable ? (
    <button className="icon-button" onClick={onSearch} aria-label={copy.search}>
      <Search />
    </button>
  ) : (
    <span aria-hidden="true" />
  );
  if (profile)
    return (
      <header className="header app-header profile-app-header">
        <button
          className="icon-button"
          onClick={onBack || onMenu}
          aria-label={copy.detail.back}
        >
          <BackIcon />
        </button>
        <span className="profile-header-title">
          <strong>{title}</strong>
          {subtitle && <small>{subtitle}</small>}
        </span>
        {searchButton}
      </header>
    );
  return (
    <header className="header app-header">
      <button className="icon-button" onClick={onMenu} aria-label={copy.menu}>
        <Menu />
      </button>
      <strong className="header-title">
        {title === copy.appName ? (
          <img className="header-logo" src={appLogoPath} alt={copy.appName} />
        ) : (
          title
        )}
      </strong>
      {searchButton}
    </header>
  );
}

function NavIcon({ name, active }: { name: NavIconName; active: boolean }) {
  return (
    <span
      className={`nav-icon nav-icon-${name}${active ? " active" : ""}`}
      aria-hidden="true"
    >
      <img
        className="nav-icon-default"
        src={`${buttonIconBase}${name}.svg`}
        alt=""
      />
      <img
        className="nav-icon-active"
        src={`${buttonIconBase}${name}_ac.svg`}
        alt=""
      />
    </span>
  );
}

function CollectionTypeIcon({ type }: { type: CollectionType }) {
  const iconName = type === "account" ? "user" : type;
  return (
    <img
      className="collection-type-icon"
      src={`${sidebarCollectionIconBase}${iconName}.svg`}
      alt=""
      aria-hidden="true"
    />
  );
}

function CollectionAvatarIcon({ collection }: { collection: Collection }) {
  const avatarUrl = collectionAvatarSrc(collection);
  if (avatarUrl)
    return (
      <img
        className="collection-avatar-icon"
        src={avatarUrl}
        alt=""
        aria-hidden="true"
        onError={(e) =>
          useCollectionAvatarFallback(e.currentTarget, collection)
        }
      />
    );
  return <CollectionTypeIcon type={collection.type} />;
}

function PostActionIcon({
  name,
}: {
  name: "reply" | "retweet" | "like" | "impression";
}) {
  return (
    <img
      className="post-action-icon"
      src={`${postIconBase}${name}.svg`}
      alt=""
      aria-hidden="true"
    />
  );
}

function PostBookmarkIcon({ marked }: { marked: boolean }) {
  return (
    <span
      className={`post-image-icon bookmark-image-icon ${marked ? "marked-icon" : ""}`}
      aria-hidden="true"
    >
      <img
        className="icon-default"
        src={`${postIconBase}bookmark${marked ? "_mk" : ""}.svg`}
        alt=""
      />
      {!marked && (
        <img
          className="icon-hover"
          src={`${postIconBase}bookmark_ho.svg`}
          alt=""
        />
      )}
    </span>
  );
}

function PostShareIcon() {
  return (
    <span className="post-image-icon share-image-icon" aria-hidden="true">
      <img className="icon-default" src={`${postIconBase}share.svg`} alt="" />
      <img className="icon-hover" src={`${postIconBase}share_ho.svg`} alt="" />
    </span>
  );
}

function MediaGrid({
  media,
  copy,
  className = "",
  postUrl,
  onMediaOpen,
}: {
  media: Media[];
  copy: Copy;
  className?: string;
  postUrl?: string;
  onMediaOpen?: (index: number) => void;
}) {
  const items = displayMediaItems(media).slice(0, 4);
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(items.length > 1);
  const updateNav = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    setCanPrev(track.scrollLeft > 4);
    setCanNext(track.scrollLeft + track.clientWidth < track.scrollWidth - 4);
  }, []);
  useEffect(() => {
    if (items.length <= 1) return;
    updateNav();
  }, [items.length, updateNav]);
  if (items.length <= 1) {
    return (
      <div className={`media-grid ${className}`.trim()}>
        {items.map((m, i) => (
          <MediaItem
            key={`${m.url}-${i}`}
            media={m}
            copy={copy}
            index={i}
            postUrl={postUrl}
            onMediaOpen={onMediaOpen}
          />
        ))}
      </div>
    );
  }
  const scrollStep = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    const slides = Array.from(track.children) as HTMLElement[];
    if (!slides.length) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const targetForIndex = (index: number) => {
      if (index <= 0) return 0;
      if (index >= slides.length - 1) return maxScroll;
      const slide = slides[index];
      const centered =
        slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2;
      return Math.max(0, Math.min(maxScroll, centered));
    };
    let currentIndex = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < slides.length; index += 1) {
      const distance = Math.abs(targetForIndex(index) - track.scrollLeft);
      if (distance < bestDistance) {
        bestDistance = distance;
        currentIndex = index;
      }
    }
    const nextIndex = Math.max(
      0,
      Math.min(slides.length - 1, currentIndex + direction),
    );
    track.scrollTo({
      left: targetForIndex(nextIndex),
      behavior: "smooth",
    });
  };
  return (
    <div
      className={`media-carousel ${className}`.trim()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        ref={trackRef}
        className="media-carousel-track"
        onScroll={updateNav}
      >
        {items.map((m, i) => (
          <MediaItem
            key={`${m.url}-${i}`}
            media={m}
            copy={copy}
            index={i}
            postUrl={postUrl}
            onMediaOpen={onMediaOpen}
          />
        ))}
      </div>
      {canPrev && (
        <button
          type="button"
          className="media-carousel-nav prev"
          aria-label="前の画像"
          onClick={(e) => {
            e.stopPropagation();
            scrollStep(-1);
          }}
        >
          <ChevronLeft size={20} />
        </button>
      )}
      {canNext && (
        <button
          type="button"
          className="media-carousel-nav next"
          aria-label="次の画像"
          onClick={(e) => {
            e.stopPropagation();
            scrollStep(1);
          }}
        >
          <ChevronRight size={20} />
        </button>
      )}
    </div>
  );
}
const videoMimeType = (url: string) =>
  /\.webm(?:[?#].*)?$/i.test(url)
    ? "video/webm"
    : /\.mov(?:[?#].*)?$/i.test(url)
      ? "video/quicktime"
      : /\.m3u8(?:[?#].*)?$/i.test(url)
        ? "application/x-mpegURL"
        : "video/mp4";
const formatVideoTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};
const isGifMedia = (media: Media) =>
  (media.type || "").toLowerCase() === "gif" ||
  /\/tweet_video\//i.test(media.url);
function InlineVideoPlayer({
  media,
  copy,
  onError,
}: {
  media: Media;
  copy: Copy;
  onError: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [muted, setMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const isGif = isGifMedia(media);
  useEffect(() => {
    const onFullscreenChange = () => {
      setFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);
  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  };
  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const next = !video.muted;
    video.muted = next;
    setMuted(next);
  };
  const handleSeek = (value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = value;
    setCurrentTime(value);
  };
  const togglePip = () => {
    const video = videoRef.current as
      | (HTMLVideoElement & {
          requestPictureInPicture?: () => Promise<unknown>;
        })
      | null;
    if (!video) return;
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => {});
    } else if (typeof video.requestPictureInPicture === "function") {
      void video.requestPictureInPicture().catch(() => {});
    }
  };
  const toggleFullscreen = () => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (typeof container.requestFullscreen === "function") {
      void container.requestFullscreen().catch(() => {});
    }
  };
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const canPip =
    typeof document !== "undefined" &&
    "pictureInPictureEnabled" in document &&
    Boolean(document.pictureInPictureEnabled);
  return (
    <div
      ref={containerRef}
      className={`media-item video-media x-video-player${playing ? " is-playing" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        togglePlay();
      }}
    >
      <video
        ref={videoRef}
        poster={media.posterUrl}
        muted={muted}
        loop={isGif}
        preload="metadata"
        playsInline
        onPlay={() => {
          setPlaying(true);
          setHasStarted(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        onError={onError}
      >
        <source src={media.url} type={videoMimeType(media.url)} />
        <a href={media.url} target="_blank" rel="noreferrer">
          {copy.detail.open}
        </a>
      </video>
      {isGif && <span className="x-video-gif-badge">GIF</span>}
      {!hasStarted && (
        <button
          type="button"
          className="media-play-indicator x-video-center-play"
          aria-label="動画を再生"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
        >
          <Play size={28} fill="currentColor" />
        </button>
      )}
      <div
        className="x-video-controls"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="x-video-progress-wrap">
          <div className="x-video-progress-track">
            <div
              className="x-video-progress-fill"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div
            className="x-video-progress-thumb"
            style={{ left: `${progress}%` }}
          />
          <input
            type="range"
            className="x-video-seek"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(currentTime, duration || 0)}
            aria-label="再生位置"
            onChange={(e) => handleSeek(Number(e.target.value))}
          />
        </div>
        <div className="x-video-bar">
          <button
            type="button"
            className="x-video-btn"
            onClick={togglePlay}
            aria-label={playing ? "一時停止" : "再生"}
          >
            {playing ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" />
            )}
          </button>
          <div className="x-video-right">
            {!isGif && (
              <span className="x-video-time">
                {formatVideoTime(currentTime)} / {formatVideoTime(duration)}
              </span>
            )}
            <button
              type="button"
              className="x-video-btn"
              onClick={toggleMute}
              aria-label={muted ? "ミュート解除" : "ミュート"}
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
            {canPip && (
              <button
                type="button"
                className="x-video-btn"
                onClick={togglePip}
                aria-label="ピクチャー イン ピクチャー"
              >
                <PictureInPicture2 size={17} />
              </button>
            )}
            <button
              type="button"
              className="x-video-btn"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? "全画面解除" : "全画面"}
            >
              {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function MediaItem({
  media,
  copy,
  index,
  postUrl,
  onMediaOpen,
}: {
  media: Media;
  copy: Copy;
  index: number;
  postUrl?: string;
  onMediaOpen?: (index: number) => void;
}) {
  const [videoFailed, setVideoFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const imageFallback = (
    <span className="media-fallback-content">
      <Image size={28} strokeWidth={1.8} />
      <span>メディアを表示できません</span>
    </span>
  );
  if (isVideoMedia(media) && videoFailed) {
    const content = media.posterUrl ? (
      <img
        src={media.posterUrl}
        alt={media.altText || copy.mediaAlt}
        loading="lazy"
        decoding="async"
      />
    ) : (
      <span className="video-fallback-text">{copy.detail.open}</span>
    );
    return postUrl ? (
      <a
        className="media-item video-fallback"
        href={postUrl}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        {content}
      </a>
    ) : onMediaOpen ? (
      <button
        type="button"
        className="media-item media-open-button video-fallback"
        onClick={(e) => {
          e.stopPropagation();
          onMediaOpen(index);
        }}
      >
        {content}
      </button>
    ) : (
      <a
        className="media-item video-fallback"
        href={media.url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        {content}
      </a>
    );
  }
  if (isVideoMedia(media))
    return (
      <InlineVideoPlayer
        media={media}
        copy={copy}
        onError={() => setVideoFailed(true)}
      />
    );
  if (imageFailed && onMediaOpen)
    return (
      <button
        type="button"
        className="media-item media-open-button media-fallback"
        onClick={(e) => {
          e.stopPropagation();
          onMediaOpen(index);
        }}
      >
        {imageFallback}
      </button>
    );
  if (imageFailed)
    return (
      <a
        className="media-item media-fallback"
        href={media.url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        {imageFallback}
      </a>
    );
  if (onMediaOpen)
    return (
      <button
        type="button"
        className="media-item media-open-button"
        onClick={(e) => {
          e.stopPropagation();
          onMediaOpen(index);
        }}
      >
        <img
          src={media.url}
          alt={media.altText || copy.mediaAlt}
          loading="lazy"
          decoding="async"
          onError={() => setImageFailed(true)}
        />
      </button>
    );
  return (
    <a
      className="media-item"
      href={media.url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
    >
      <img
        src={media.url}
        alt={media.altText || copy.mediaAlt}
        loading="lazy"
        decoding="async"
        onError={() => setImageFailed(true)}
      />
    </a>
  );
}

function MediaViewer({
  state,
  copy,
  locale,
  bookmarked,
  onClose,
  onBookmark,
  onCopy,
  onNavigate,
}: {
  state: MediaViewerState;
  copy: Copy;
  locale: string;
  bookmarked: boolean;
  onClose: () => void;
  onBookmark: (p: Post) => void;
  onCopy: (value: string, message: string) => void;
  onNavigate: (index: number) => void;
}) {
  const media = displayMediaItems(state.post.media || []);
  const index = Math.min(
    Math.max(state.index, 0),
    Math.max(media.length - 1, 0),
  );
  const current = media[index];
  const [viewerVideoFailed, setViewerVideoFailed] = useState(false);
  const [viewerVideoStarted, setViewerVideoStarted] = useState(false);
  const viewerVideoRef = useRef<HTMLVideoElement>(null);
  const username =
    state.post.username || state.collection?.accountProfile?.username;
  const authorName = displayAuthorName(
    state.post,
    copy,
    state.collection?.accountProfile?.displayName || state.collection?.title,
    state.collection?.accountProfile?.username,
  );
  const avatarUrl = postAvatarSrc(
    state.collection?.accountProfile,
    state.post,
    state.collection?.accountProfile?.username,
  );
  const url = postCanonicalUrl(
    state.post,
    state.collection?.accountProfile?.username,
  );
  const count = (n?: number) => compactNonZero(n, locale);
  const replyingTo = replyTargetUsername(state.post);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && index > 0) onNavigate(index - 1);
      if (event.key === "ArrowRight" && index < media.length - 1)
        onNavigate(index + 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, media.length, onClose, onNavigate]);
  useEffect(() => {
    setViewerVideoFailed(false);
    setViewerVideoStarted(false);
  }, [current?.url]);
  if (!current) return null;
  return (
    <div className="media-viewer-layer" role="dialog" aria-modal="true">
      <section className="media-viewer-stage">
        <button
          className="media-viewer-close"
          onClick={onClose}
          aria-label={copy.cancel}
        >
          <X size={24} />
        </button>
        {index > 0 && (
          <button
            className="media-viewer-nav prev"
            onClick={() => onNavigate(index - 1)}
            aria-label={copy.detail.back}
          >
            <ChevronLeft size={30} />
          </button>
        )}
        {isVideoMedia(current) ? (
          viewerVideoFailed ? (
            <div className="media-viewer-fallback">
              {current.posterUrl ? (
                <img
                  className="media-viewer-media"
                  src={current.posterUrl}
                  alt={current.altText || copy.mediaAlt}
                />
              ) : (
                <span className="media-viewer-fallback-label">
                  {copy.detail.open}
                </span>
              )}
              <a
                className="media-viewer-fallback-play"
                href={url || current.url}
                target="_blank"
                rel="noreferrer"
                aria-label={copy.detail.open}
              >
                <Play size={42} fill="currentColor" />
              </a>
            </div>
          ) : (
            <div className="media-viewer-video-wrap">
              <video
                ref={viewerVideoRef}
                className="media-viewer-media"
                poster={current.posterUrl}
                controls
                playsInline
                onPlay={() => setViewerVideoStarted(true)}
                onPause={() => setViewerVideoStarted(false)}
                onError={() => setViewerVideoFailed(true)}
              >
                <source src={current.url} type={videoMimeType(current.url)} />
              </video>
              {!viewerVideoStarted && (
                <button
                  type="button"
                  className="media-viewer-play"
                  onClick={(event) => {
                    event.stopPropagation();
                    void viewerVideoRef.current?.play();
                  }}
                  aria-label="動画を再生"
                >
                  <Play size={42} fill="currentColor" />
                </button>
              )}
            </div>
          )
        ) : (
          <img
            className="media-viewer-media"
            src={current.url}
            alt={current.altText || copy.mediaAlt}
          />
        )}
        {index < media.length - 1 && (
          <button
            className="media-viewer-nav next"
            onClick={() => onNavigate(index + 1)}
            aria-label={copy.detail.open}
          >
            <ChevronLeft size={30} />
          </button>
        )}
        <div className="media-viewer-bottom-actions">
          <span>
            <PostActionIcon name="reply" /> {count(state.post.replyCount)}
          </span>
          <span>
            <PostActionIcon name="retweet" /> {count(state.post.repostCount)}
          </span>
          <span>
            <PostActionIcon name="like" /> {count(state.post.likeCount)}
          </span>
          <span>
            <PostActionIcon name="impression" />{" "}
            {compact(state.post.viewCount, locale)}
          </span>
          <button
            onClick={() => onBookmark(state.post)}
            className={bookmarked ? "marked" : ""}
            aria-label={copy.nav.bookmarks}
          >
            <PostBookmarkIcon marked={bookmarked} />
          </button>
          {url && <PostShareMenu url={url} copy={copy} onCopy={onCopy} />}
        </div>
      </section>
      <aside className="media-viewer-side">
        <article className="media-viewer-post">
          <div className="detail-post-author">
            <div className="avatar">
              <img
                src={profileIconSrc(avatarUrl)}
                alt=""
                onError={(e) => useDefaultProfileIcon(e.currentTarget)}
              />
            </div>
            <div className="detail-author-text">
              <b>{authorName}</b>
              {username && <span>@{username.replace(/^@/, "")}</span>}
            </div>
            <PostMoreMenu
              post={state.post}
              copy={copy}
              fallbackUsername={username}
              onCopy={onCopy}
            />
          </div>
          {replyingTo && (
            <ReplyToNotice username={replyingTo} locale={locale} />
          )}
          <p className="detail-post-text">
            {renderPostText(state.post.text, state.post.urls, {
              hideTrailingShortUrls: Boolean(
                state.post.media?.length || state.post.quotedPost,
              ),
              hideStatusUrls: Boolean(state.post.quotedPost),
            })}
          </p>
          <DetailMeta
            createdAt={state.post.createdAt}
            viewCount={state.post.viewCount}
            locale={locale}
          />
          <div className="media-viewer-side-actions">
            <span>
              <PostActionIcon name="reply" /> {count(state.post.replyCount)}
            </span>
            <span>
              <PostActionIcon name="retweet" /> {count(state.post.repostCount)}
            </span>
            <span>
              <PostActionIcon name="like" /> {count(state.post.likeCount)}
            </span>
            <button
              onClick={() => onBookmark(state.post)}
              className={bookmarked ? "marked" : ""}
              aria-label={copy.nav.bookmarks}
            >
              <PostBookmarkIcon marked={bookmarked} />{" "}
              {count(state.post.sourceBookmarkCount)}
            </button>
            {url && <PostShareMenu url={url} copy={copy} onCopy={onCopy} />}
          </div>
        </article>
      </aside>
    </div>
  );
}

function QuotedPostCard({
  post,
  copy,
  locale,
  avatarUrl,
  linkedPost,
  onDetail,
  onMediaOpen,
}: {
  post: EmbeddedPost;
  copy: Copy;
  locale: string;
  avatarUrl?: string;
  linkedPost?: Post;
  onDetail?: (post: Post) => void;
  onMediaOpen?: (post: Post, index: number) => void;
}) {
  const username = post.username?.replace(/^@/, "");
  const generatedPostId = useRef(createId("quoted")).current;
  const mediaPost: Post = linkedPost || {
    id: post.id || idFromPostUrl(post.postUrl || "")?.[2] || generatedPostId,
    text: post.text || "",
    createdAt: post.createdAt || "",
    authorName: post.authorName,
    username,
    postUrl: post.postUrl,
    media: post.media,
  };
  if (post.media?.length) {
    const openQuoteMedia = (index: number) => {
      if (onMediaOpen) onMediaOpen(mediaPost, index);
      else
        window.dispatchEvent(
          new CustomEvent("twview-open-media", {
            detail: { post: mediaPost, index },
          }),
        );
    };
    const mediaContent = (
      <>
        <div className="quote-card-header">
          <div
            className="quote-avatar"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <img
              src={profileIconSrc(avatarUrl || post.authorAvatarUrl)}
              alt=""
              onError={(e) => useDefaultProfileIcon(e.currentTarget)}
            />
          </div>
          <b>{post.authorName || username || copy.unknownAuthor}</b>
          {username && <span>@{username}</span>}
          {post.createdAt && <span>· {dateText(post.createdAt, locale)}</span>}
        </div>
        {post.text && (
          <p>
            {renderPostText(post.text, post.urls, {
              hideTrailingShortUrls: true,
              hideStatusUrls: Boolean(post.quotedPost || post.type === "quote"),
            })}
          </p>
        )}
        <MediaGrid
          media={post.media}
          copy={copy}
          className="quote-media-grid"
          postUrl={postCanonicalUrl(mediaPost, username)}
          onMediaOpen={openQuoteMedia}
        />
      </>
    );
    if (linkedPost && onDetail)
      return (
        <div
          role="button"
          tabIndex={0}
          className="quote-card quote-card-button"
          onClick={(e) => {
            e.stopPropagation();
            onDetail(linkedPost);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onDetail(linkedPost);
            }
          }}
        >
          {mediaContent}
        </div>
      );
    return post.postUrl ? (
      <div
        role="link"
        tabIndex={0}
        className="quote-card quote-card-link"
        onClick={(e) => {
          e.stopPropagation();
          if ((e.target as HTMLElement).closest("a,button")) return;
          window.open(post.postUrl, "_blank", "noopener,noreferrer");
        }}
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest("a,button")) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            window.open(post.postUrl, "_blank", "noopener,noreferrer");
          }
        }}
      >
        {mediaContent}
      </div>
    ) : (
      <div className="quote-card">{mediaContent}</div>
    );
  }
  const content = (
    <>
      <div className="quote-card-header">
        <div
          className="quote-avatar"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <img
            src={profileIconSrc(avatarUrl || post.authorAvatarUrl)}
            alt=""
            onError={(e) => useDefaultProfileIcon(e.currentTarget)}
          />
        </div>
        <b>{post.authorName || username || copy.unknownAuthor}</b>
        {username && <span>@{username}</span>}
        {post.createdAt && <span>· {dateText(post.createdAt, locale)}</span>}
      </div>
      {post.text && (
        <p>
          {renderPostText(post.text, post.urls, {
            hideTrailingShortUrls: Boolean(
              post.media?.length || post.quotedPost || post.type === "quote",
            ),
            hideStatusUrls: Boolean(post.quotedPost || post.type === "quote"),
          })}
        </p>
      )}
      {post.media?.length ? (
        <MediaGrid
          media={post.media}
          copy={copy}
          className="quote-media-grid"
        />
      ) : null}
    </>
  );
  if (linkedPost && onDetail)
    return (
      <div
        role="button"
        tabIndex={0}
        className="quote-card quote-card-button"
        onClick={(e) => {
          e.stopPropagation();
          onDetail(linkedPost);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            onDetail(linkedPost);
          }
        }}
      >
        {content}
      </div>
    );
  return post.postUrl ? (
    <div
      role="link"
      tabIndex={0}
      className="quote-card quote-card-link"
      onClick={(e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest("a,button")) return;
        window.open(post.postUrl, "_blank", "noopener,noreferrer");
      }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest("a,button")) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          window.open(post.postUrl, "_blank", "noopener,noreferrer");
        }
      }}
    >
      {content}
    </div>
  ) : (
    <div className="quote-card">{content}</div>
  );
}

function ReplyParentPost({
  post,
  copy,
  locale,
  avatarUrl,
}: {
  post: EmbeddedPost;
  copy: Copy;
  locale: string;
  avatarUrl?: string;
}) {
  const username = post.username?.replace(/^@/, "");
  const content = (
    <>
      <div
        className="reply-parent-avatar"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <img
          src={profileIconSrc(avatarUrl || post.authorAvatarUrl)}
          alt=""
          onError={(e) => useDefaultProfileIcon(e.currentTarget)}
        />
      </div>
      <div className="reply-parent-body">
        <div className="post-top">
          <b>{post.authorName || username || copy.unknownAuthor}</b>
          {username && <span>@{username}</span>}
          {post.createdAt && <span>· {dateText(post.createdAt, locale)}</span>}
        </div>
        {post.text && (
          <p>
            {renderPostText(post.text, post.urls, {
              hideTrailingShortUrls: Boolean(
                post.media?.length || post.quotedPost || post.type === "quote",
              ),
              hideStatusUrls: Boolean(post.quotedPost || post.type === "quote"),
            })}
          </p>
        )}
        {post.media?.length ? (
          <MediaGrid
            media={post.media}
            copy={copy}
            className="reply-parent-media"
          />
        ) : null}
        {post.quotedPost && (
          <QuotedPostCard post={post.quotedPost} copy={copy} locale={locale} />
        )}
        <div className="reply-parent-actions">
          <span>
            <PostActionIcon name="reply" />{" "}
            {compactNonZero(post.replyCount, locale)}
          </span>
          <span>
            <PostActionIcon name="retweet" />{" "}
            {compactNonZero(post.repostCount, locale)}
          </span>
          <span>
            <PostActionIcon name="like" />{" "}
            {compactNonZero(post.likeCount, locale)}
          </span>
          <span>
            <PostActionIcon name="impression" />{" "}
            {compact(post.viewCount, locale)}
          </span>
        </div>
      </div>
    </>
  );
  return post.postUrl ? (
    <a
      className="reply-parent-post"
      href={post.postUrl}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
    >
      {content}
    </a>
  ) : (
    <div className="reply-parent-post">{content}</div>
  );
}

function ReplyToNotice({
  username,
  locale,
}: {
  username: string;
  locale: string;
}) {
  const handleName = username.replace(/^@/, "");
  if (!handleName) return null;
  const isJa = locale.toLowerCase().startsWith("ja");
  return (
    <div className="reply-to-notice">
      {isJa ? "返信先: " : "Replying to "}
      <span>@{handleName}</span>
      {isJa ? "さん" : ""}
    </div>
  );
}

function RepostNotice({ name, locale }: { name: string; locale: string }) {
  if (!name) return null;
  const isJa = locale.toLowerCase().startsWith("ja");
  return (
    <div className="repost-notice">
      <span className="repost-notice-icon">
        <PostActionIcon name="retweet" />
      </span>
      <span className="repost-notice-text">
        {isJa ? `${name}さんがリポスト` : `${name} reposted`}
      </span>
    </div>
  );
}

function DetailMeta({
  createdAt,
  viewCount,
  locale,
}: {
  createdAt: string;
  viewCount?: number;
  locale: string;
}) {
  const date = detailDateTimeText(createdAt, locale);
  const isJa = locale.toLowerCase().startsWith("ja");
  return (
    <div className="detail-meta">
      {date && <span>{date}</span>}
      {date && viewCount !== undefined && <span aria-hidden="true"> · </span>}
      {viewCount !== undefined && (
        <span>
          <strong className="detail-views-count">
            {compact(viewCount, locale)}
          </strong>
          {isJa ? " 件の表示" : " views"}
        </span>
      )}
    </div>
  );
}

function BackIcon() {
  return (
    <img
      className="back-icon"
      src={`${profileIconBase}arrow-left.svg`}
      alt=""
      aria-hidden="true"
    />
  );
}

function TabCaret() {
  return (
    <svg
      className="tab-caret"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 640 640"
      aria-hidden="true"
    >
      <path d="M297.4 438.6C309.9 451.1 330.2 451.1 342.7 438.6L502.7 278.6C515.2 266.1 515.2 245.8 502.7 233.3C490.2 220.8 469.9 220.8 457.4 233.3L320 370.7L182.6 233.4C170.1 220.9 149.8 220.9 137.3 233.4C124.8 245.9 124.8 266.2 137.3 278.7L297.3 438.7z" />
    </svg>
  );
}

function SortNextIcon() {
  return (
    <svg
      className="sort-next"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 640 640"
      aria-hidden="true"
    >
      <path d="M439.1 297.4C451.6 309.9 451.6 330.2 439.1 342.7L279.1 502.7C266.6 515.2 246.3 515.2 233.8 502.7C221.3 490.2 221.3 469.9 233.8 457.4L371.2 320L233.9 182.6C221.4 170.1 221.4 149.8 233.9 137.3C246.4 124.8 266.7 124.8 279.2 137.3L439.2 297.3z" />
    </svg>
  );
}
function SortCheckIcon() {
  return (
    <img
      className="sort-check"
      src={`${profileSortIconBase}check.svg`}
      alt=""
      aria-hidden="true"
    />
  );
}

function DrawerContentLegacy({
  collections,
  total,
  currentView,
  copy,
  locale,
  onNav,
  onSelect,
  activeId,
}: {
  collections: Collection[];
  total: number;
  currentView: View;
  copy: Copy;
  locale: string;
  onNav: (v: View) => void;
  onSelect: (c: Collection) => void;
  activeId?: string;
}) {
  const hasCollections = collections.length > 0;
  return (
    <div className="drawer-inner">
      <div className="brand">
        <img className="brand-logo" src={appLogoPath} alt={copy.appName} />
        <span>{copy.brandCounts(total, collections.length, locale)}</span>
      </div>
      <nav className="menu-nav">
        <button
          className={currentView === "timeline" ? "active" : ""}
          onClick={() => onNav("timeline")}
        >
          <NavIcon name="home" active={currentView === "timeline"} />{" "}
          {copy.nav.home}
        </button>
        <button
          className={currentView === "bookmarks" ? "active" : ""}
          onClick={() => onNav("bookmarks")}
        >
          <NavIcon name="bookmark" active={currentView === "bookmarks"} />{" "}
          {copy.nav.bookmarks}
        </button>
        <button
          className={currentView === "collections" ? "active" : ""}
          onClick={() => onNav("collections")}
        >
          <NavIcon name="layout-grid" active={currentView === "collections"} />{" "}
          {copy.nav.collections}
        </button>
        <button
          className={currentView === "import" ? "active" : ""}
          onClick={() => onNav("import")}
        >
          <NavIcon name="file-import" active={currentView === "import"} />{" "}
          {copy.nav.import}
        </button>
        <button
          className={currentView === "fetch" ? "active" : ""}
          onClick={() => onNav("fetch")}
        >
          <NavIcon
            name="cloud-download"
            active={currentView === "fetch"}
          />{" "}
          {copy.nav.fetch}
        </button>
      </nav>
      {hasCollections && (
        <div className="drawer-collections">
          <small>{copy.nav.collections.toUpperCase()}</small>
          {collections.slice(0, 6).map((c) => (
            <button
              className={c.id === activeId ? "selected" : ""}
              key={c.id}
              onClick={() => onSelect(c)}
            >
              <span>
                <CollectionAvatarIcon collection={c} />
              </span>
              <b>{collectionDisplayTitle(c)}</b>
              <em>{numberText(c.posts.length, locale)}</em>
            </button>
          ))}
        </div>
      )}
      <nav className="menu-nav bottom">
        <button
          className={currentView === "settings" ? "active" : ""}
          onClick={() => onNav("settings")}
        >
          <NavIcon name="settings" active={currentView === "settings"} />{" "}
          {copy.nav.settings}
        </button>
        {hasCollections && (
          <button
            className={currentView === "info" ? "active" : ""}
            onClick={() => onNav("info")}
          >
            <NavIcon name="info-circle" active={currentView === "info"} />{" "}
            {copy.nav.info}
          </button>
        )}
      </nav>
    </div>
  );
}

function DrawerContent({
  collections,
  total,
  currentView,
  copy,
  locale,
  onNav,
  onSelect,
  activeId,
}: {
  collections: Collection[];
  total: number;
  currentView: View;
  copy: Copy;
  locale: string;
  onNav: (v: View) => void;
  onSelect: (c: Collection) => void;
  activeId?: string;
}) {
  const hasCollections = collections.length > 0;
  return (
    <div className="drawer-inner">
      <div className="brand">
        <img className="brand-logo" src={appLogoPath} alt={copy.appName} />
        <span>{copy.brandCounts(total, collections.length, locale)}</span>
      </div>
      <nav className="menu-nav">
        <button
          className={currentView === "timeline" ? "active" : ""}
          onClick={() => onNav("timeline")}
        >
          <NavIcon name="home" active={currentView === "timeline"} />{" "}
          {copy.nav.home}
        </button>
        <button
          className={currentView === "bookmarks" ? "active" : ""}
          onClick={() => onNav("bookmarks")}
        >
          <NavIcon name="bookmark" active={currentView === "bookmarks"} />{" "}
          {copy.nav.bookmarks}
        </button>
        <button
          className={currentView === "collections" ? "active" : ""}
          onClick={() => onNav("collections")}
        >
          <NavIcon name="layout-grid" active={currentView === "collections"} />{" "}
          {copy.nav.collections}
        </button>
        <button
          className={currentView === "import" ? "active" : ""}
          onClick={() => onNav("import")}
        >
          <NavIcon name="file-import" active={currentView === "import"} />{" "}
          {copy.nav.import}
        </button>
        <button
          className={currentView === "fetch" ? "active" : ""}
          onClick={() => onNav("fetch")}
        >
          <NavIcon
            name="cloud-download"
            active={currentView === "fetch"}
          />{" "}
          {copy.nav.fetch}
        </button>
      </nav>
      {hasCollections && (
        <div className="drawer-collections">
          <small>{copy.nav.collections.toUpperCase()}</small>
          {collections.slice(0, 6).map((collection) => (
            <button
              className={collection.id === activeId ? "selected" : ""}
              key={collection.id}
              onClick={() => onSelect(collection)}
            >
              <span>
                <CollectionAvatarIcon collection={collection} />
              </span>
              <b>{collectionDisplayTitle(collection)}</b>
              <em>{numberText(collectionItemCount(collection), locale)}</em>
            </button>
          ))}
        </div>
      )}
      <nav className="menu-nav bottom">
        <button
          className={currentView === "settings" ? "active" : ""}
          onClick={() => onNav("settings")}
        >
          <NavIcon name="settings" active={currentView === "settings"} />{" "}
          {copy.nav.settings}
        </button>
        {hasCollections && (
          <button
            className={currentView === "info" ? "active" : ""}
            onClick={() => onNav("info")}
          >
            <NavIcon name="info-circle" active={currentView === "info"} />{" "}
            {copy.nav.info}
          </button>
        )}
      </nav>
    </div>
  );
}

function Timeline({
  collection,
  copy,
  locale,
  query,
  advancedFilters,
  bookmarks,
  onBookmark,
  onDetail,
  onMediaOpen,
  onCopy,
  onProfileEdit,
  onAudienceSelect,
}: {
  collection: Collection;
  copy: Copy;
  locale: string;
  query: string;
  advancedFilters: AdvancedSearchFilters;
  bookmarks: string[];
  onBookmark: (p: Post) => void;
  onDetail: (p: Post) => void;
  onMediaOpen: (post: Post, collection: Collection, index: number) => void;
  onCopy: (value: string, message: string) => void;
  onProfileEdit: (collection: Collection, profile: Profile) => void;
  onAudienceSelect?: (type: AudienceType) => void;
}) {
  const [tab, setTab] = useState<TimelineTab>(() =>
    savedTimelineTab(collection.id),
  );
  const [contentTab, setContentTab] = useState<TimelineTab>(() =>
    savedTimelineTab(collection.id),
  );
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [contentSortMode, setContentSortMode] = useState<SortMode>("newest");
  const [sortOpen, setSortOpen] = useState(false);
  const [sortSubmenuOpen, setSortSubmenuOpen] = useState(false);
  const [tabLoading, setTabLoading] = useState(false);
  const [readyViewKey, setReadyViewKey] = useState("");
  const [visibleCount, setVisibleCount] = useState(timelinePageSize);
  const tabTimer = useRef<number | null>(null);
  const switchRaf = useRef<number | null>(null);
  const timelineContentRef = useRef<HTMLDivElement | null>(null);
  const deferredQuery = useDeferredValue(query);
  const parsedQuery = useMemo(
    () => parseSearchQuery(deferredQuery),
    [deferredQuery],
  );
  const advancedActive = hasAdvancedSearchFilters(advancedFilters);
  const searchMode = deferredQuery.trim().length > 0 || advancedActive;
  const hasReposts = useMemo(
    () => collection.posts.some((post) => post.type === "repost"),
    [collection.posts],
  );
  const account = collection.type === "account";
  const searchablePosts = useMemo(
    () =>
      searchMode
        ? collection.posts.map((post) => ({
            post,
            haystack: normalizeSearchText(
              postSearchText(post, collection.type),
            ),
          }))
        : [],
    [searchMode, collection.posts, collection.type],
  );
  const searchKey = useMemo(
    () =>
      searchMode
        ? JSON.stringify({ query: deferredQuery.trim(), advancedFilters })
        : "",
    [searchMode, deferredQuery, advancedFilters],
  );
  const previousSearchKey = useRef("");
  const wasSearchMode = useRef(false);
  useEffect(
    () => () => {
      if (tabTimer.current) window.clearTimeout(tabTimer.current);
      if (switchRaf.current) window.cancelAnimationFrame(switchRaf.current);
    },
    [],
  );
  useEffect(() => {
    if (tabTimer.current) window.clearTimeout(tabTimer.current);
    if (switchRaf.current) window.cancelAnimationFrame(switchRaf.current);
    setSortOpen(false);
    setSortSubmenuOpen(false);
    setTabLoading(false);
    const savedTab = savedTimelineTab(collection.id);
    const nextTab = !account && savedTab === "replies" ? "posts" : savedTab;
    setTab(nextTab);
    setContentTab(nextTab);
  }, [collection.id, account]);
  useEffect(() => {
    if (searchMode) return;
    const saved = load<Record<string, TimelineTab>>(timelineTabsKey, {});
    saveJson(timelineTabsKey, { ...saved, [collection.id]: tab });
  }, [collection.id, tab, searchMode]);
  useEffect(() => {
    if (!hasReposts && tab === "reposts") {
      setTab("posts");
      setContentTab("posts");
    }
  }, [hasReposts, tab]);
  useEffect(() => {
    if (searchMode) {
      if (previousSearchKey.current !== searchKey) {
        if (tabTimer.current) window.clearTimeout(tabTimer.current);
        if (switchRaf.current) window.cancelAnimationFrame(switchRaf.current);
        setSortOpen(false);
        setSortSubmenuOpen(false);
        setTabLoading(false);
        setTab("posts");
        setContentTab("posts");
        previousSearchKey.current = searchKey;
      }
      wasSearchMode.current = true;
      return;
    }
    previousSearchKey.current = "";
    if (wasSearchMode.current) {
      const savedTab = savedTimelineTab(collection.id);
      setTab(savedTab);
      setContentTab(savedTab);
      wasSearchMode.current = false;
    }
  }, [collection.id, searchKey, searchMode]);
  const posts = useMemo(() => {
    const source: Post[] = searchMode
      ? searchablePosts
          .filter(({ post, haystack }) => {
            if (post.type === "repost" && !advancedFilters.includeReposts)
              return false;
            const typeMatch =
              contentTab === "media" ? !!post.media?.length : true;
            return (
              typeMatch &&
              matchesParsedSearch(haystack, parsedQuery) &&
              matchesParsedSearchCommands(post, parsedQuery) &&
              (!advancedActive || matchesAdvancedSearch(post, advancedFilters))
            );
          })
          .map(({ post }) => post)
      : collection.posts.filter((post) =>
          account
            ? contentTab === "replies"
              ? post.type === "reply"
              : contentTab === "reposts"
                ? post.type === "repost"
                : contentTab === "media"
                  ? !!post.media?.length && post.type !== "repost"
                  : post.type !== "reply" && post.type !== "repost"
            : contentTab === "media"
              ? !!post.media?.length && post.type !== "repost"
              : true,
        );

    const useTrending = searchMode && contentTab === "posts";
    const usePopular = !searchMode && contentSortMode === "popular";
    const oldest = searchMode
      ? contentTab === "oldest"
      : contentSortMode === "oldest";
    const keyed = source.map((post) => ({
      post,
      ts: dateTimestamp(post.createdAt),
      score: useTrending
        ? trendingScore(post)
        : usePopular
          ? popularScore(post)
          : 0,
    }));
    keyed.sort((a, b) => {
      if (useTrending || usePopular) return b.score - a.score || b.ts - a.ts;
      return oldest ? a.ts - b.ts : b.ts - a.ts;
    });
    return keyed.map((item) => item.post);
  }, [
    collection.posts,
    searchablePosts,
    parsedQuery,
    searchMode,
    advancedFilters,
    advancedActive,
    contentTab,
    contentSortMode,
    account,
  ]);
  useEffect(
    () => setVisibleCount(timelinePageSize),
    [collection.id, searchKey, contentTab, contentSortMode, advancedActive],
  );
  useEffect(() => {
    if (visibleCount >= posts.length) return;
    const loadMore = () => {
      const distance =
        document.documentElement.scrollHeight -
        window.innerHeight -
        window.scrollY;
      if (distance < 900)
        setVisibleCount((count) =>
          Math.min(count + timelinePageSize, posts.length),
        );
    };
    loadMore();
    window.addEventListener("scroll", loadMore, { passive: true });
    return () => window.removeEventListener("scroll", loadMore);
  }, [posts.length, visibleCount]);
  const visiblePosts = useMemo(
    () => posts.slice(0, visibleCount),
    [posts, visibleCount],
  );
  const tabs = account
    ? [
        ["posts", copy.tabs.posts],
        ["replies", copy.tabs.replies],
        ...(hasReposts ? [["reposts", copy.tabs.reposts]] : []),
        ["media", copy.tabs.media],
      ]
    : [
        ["posts", copy.tabs.latest],
        ["media", copy.tabs.media],
      ];
  const activeTabLabel =
    tabs.find(([key]) => key === tab)?.[1] || copy.tabs.posts;
  const activeTabIndex = Math.max(
    0,
    tabs.findIndex(([key]) => key === tab),
  );
  const sortMenuPosition = {
    left: `clamp(82px, ${((activeTabIndex + 0.5) / tabs.length) * 100}%, calc(100% - 82px))`,
  };
  const searchTabs = [
    ["posts", copy.searchTabs.top],
    ["replies", copy.searchTabs.latest],
    ["oldest", copy.searchTabs.oldest],
    ["media", copy.searchTabs.media],
  ];
  const bookmarkSet = useMemo(() => new Set(bookmarks), [bookmarks]);
  const renderedPosts = useMemo(
    () =>
      visiblePosts.map((post) => (
        <PostCard
          key={post.id}
          post={post}
          collection={collection}
          copy={copy}
          locale={locale}
          avatarUrl={postAvatarSrc(
            collection.accountProfile,
            post,
            collection.accountProfile?.username,
          )}
          fallbackDisplayName={
            collection.accountProfile?.displayName || collection.title
          }
          fallbackUsername={collection.accountProfile?.username}
          bookmarked={bookmarkSet.has(post.id)}
          onBookmark={onBookmark}
          onDetail={onDetail}
          onMediaOpen={(post, index) => onMediaOpen(post, collection, index)}
          onCopy={onCopy}
        />
      )),
    [
      visiblePosts,
      copy,
      locale,
      collection,
      bookmarkSet,
      onBookmark,
      onDetail,
      onMediaOpen,
      onCopy,
    ],
  );
  const viewKey = `${collection.id}|${contentTab}|${contentSortMode}|${searchKey}`;
  const isTimelineLoading =
    tabLoading ||
    tab !== contentTab ||
    sortMode !== contentSortMode ||
    readyViewKey !== viewKey;
  useEffect(() => {
    if (!isTimelineLoading) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevOverscroll = html.style.overscrollBehavior;
    html.style.overflow = "clip";
    html.style.overscrollBehavior = "none";
    return () => {
      html.style.overflow = prevOverflow;
      html.style.overscrollBehavior = prevOverscroll;
    };
  }, [isTimelineLoading]);
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let doneRafId = 0;
    const cleanups: Array<() => void> = [];
    const finish = () => {
      if (cancelled) return;
      doneRafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        setReadyViewKey(viewKey);
        setTabLoading(false);
      });
    };
    const timeoutId = window.setTimeout(finish, 800);
    rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const container = timelineContentRef.current;
      if (!container) {
        finish();
        return;
      }
      const viewportHeight = (window.innerHeight || 900) * 1.25;
      const viewportWidth = window.innerWidth || 1280;
      const images = [...container.querySelectorAll("img")];
      const pending = images.filter((img) => {
        if (img.complete) return false;
        const rect = img.getBoundingClientRect();
        const inViewport =
          rect.top < viewportHeight &&
          rect.bottom > 0 &&
          rect.left < viewportWidth &&
          rect.right > 0;
        return img.loading !== "lazy" ? rect.top < viewportHeight : inViewport;
      });
      if (!pending.length) {
        window.clearTimeout(timeoutId);
        finish();
        return;
      }
      let remaining = pending.length;
      const onSettled = () => {
        remaining -= 1;
        if (remaining <= 0) {
          window.clearTimeout(timeoutId);
          finish();
        }
      };
      for (const img of pending) {
        img.addEventListener("load", onSettled, { once: true });
        img.addEventListener("error", onSettled, { once: true });
        cleanups.push(() => {
          img.removeEventListener("load", onSettled);
          img.removeEventListener("error", onSettled);
        });
      }
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(doneRafId);
      cleanups.forEach((fn) => fn());
    };
  }, [viewKey]);
  const withTimelineLoading = (immediate: () => void, deferred: () => void) => {
    if (tabTimer.current) window.clearTimeout(tabTimer.current);
    if (switchRaf.current) window.cancelAnimationFrame(switchRaf.current);
    setTabLoading(true);
    immediate();
    switchRaf.current = window.requestAnimationFrame(() => {
      switchRaf.current = null;
      deferred();
    });
  };
  const scrollTimelineTop = scrollPageTop;
  const chooseTab = (next: TimelineTab) => {
    setSortOpen(false);
    setSortSubmenuOpen(false);
    if (next === tab) return;
    withTimelineLoading(
      () => {
        setTab(next);
        scrollTimelineTop();
      },
      () => setContentTab(next),
    );
  };
  const chooseSort = (mode: SortMode) => {
    setSortOpen(false);
    setSortSubmenuOpen(false);
    if (mode === sortMode) return;
    withTimelineLoading(
      () => {
        setSortMode(mode);
        scrollTimelineTop();
      },
      () => setContentSortMode(mode),
    );
  };
  const togglePostsMenu = () => {
    setSortSubmenuOpen(false);
    setSortOpen((v) => !v);
  };
  return (
    <section className={`screen ${searchMode ? "search-results-screen" : ""}`}>
      {!searchMode && (
        <CollectionHero
          collection={collection}
          copy={copy}
          locale={locale}
          onProfileEdit={onProfileEdit}
          onAudienceSelect={onAudienceSelect}
        />
      )}
      <div className="tab-area">
        <div className="tab-row">
          {searchMode
            ? searchTabs.map(([key, label]) => (
                <button
                  key={key}
                  className={tab === key ? "active" : ""}
                  onClick={() => chooseTab(key as TimelineTab)}
                >
                  {label}
                </button>
              ))
            : tabs.map(([key, label]) => (
                <button
                  key={key}
                  className={`${tab === key ? "active sort-tab" : ""}`}
                  onClick={() =>
                    key === tab
                      ? togglePostsMenu()
                      : chooseTab(key as TimelineTab)
                  }
                >
                  {key === tab ? (
                    <span>
                      {label}
                      <TabCaret />
                    </span>
                  ) : (
                    label
                  )}
                </button>
              ))}
        </div>
        {!searchMode && sortOpen && (
          <>
            <button
              className="sort-scrim"
              aria-label={copy.cancel}
              onClick={() => {
                setSortOpen(false);
                setSortSubmenuOpen(false);
              }}
            />
            <div
              className={`sort-menu ${sortSubmenuOpen ? "sort-menu-blocked" : ""}`}
              style={sortMenuPosition}
            >
              <button
                className="selected"
                onClick={() => {
                  setSortOpen(false);
                  setSortSubmenuOpen(false);
                }}
              >
                {activeTabLabel}
                <SortCheckIcon />
              </button>
              <button
                className={sortSubmenuOpen ? "active-branch" : ""}
                onClick={() => setSortSubmenuOpen(true)}
              >
                {copy.tabs.sort}
                <SortNextIcon />
              </button>
            </div>
            {sortSubmenuOpen && (
              <div className="sort-menu sort-submenu" style={sortMenuPosition}>
                <button
                  className={sortMode === "newest" ? "selected" : ""}
                  onClick={() => chooseSort("newest")}
                >
                  <IconSortDescending stroke={1.5} /> {copy.tabs.newest}
                  <SortCheckIcon />
                </button>
                <button
                  className={sortMode === "oldest" ? "selected" : ""}
                  onClick={() => chooseSort("oldest")}
                >
                  <IconSortAscending stroke={1.5} /> {copy.tabs.oldest}
                  <SortCheckIcon />
                </button>
                <button
                  className={sortMode === "popular" ? "selected" : ""}
                  onClick={() => chooseSort("popular")}
                >
                  <IconHeart stroke={2} /> {copy.tabs.popular}
                  <SortCheckIcon />
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {!searchMode && !account && (
        <div className="results-line">
          {copy.postCount(collection.posts.length, locale)}
        </div>
      )}
      <div className={`timeline ${isTimelineLoading ? "is-loading" : ""}`}>
        {isTimelineLoading && (
          <div className="timeline-loading timeline-loading-overlay">
            <span />
          </div>
        )}
        <div
          ref={timelineContentRef}
          className={`timeline-content ${isTimelineLoading ? "is-loading" : ""}`}
        >
          {renderedPosts}
          {!isTimelineLoading && visibleCount < posts.length && (
            <div className="timeline-loading more-loading">
              <span />
            </div>
          )}
          {posts.length === 0 &&
            (searchMode ? (
              <SearchEmpty query={deferredQuery} copy={copy} />
            ) : (
              <div className="no-posts">{copy.noPosts}</div>
            ))}
        </div>
      </div>
    </section>
  );
}

function AccountCollectionPage(
  props: Parameters<typeof Timeline>[0] & {
    activeAudienceType: AudienceType | null;
    onAudienceSelect: (type: AudienceType | null) => void;
  },
) {
  const { collection, copy, locale } = props;
  const activeSection = props.activeAudienceType || "posts";
  const audiences = collection.audiences || {};
  const types = (
    ["followers", "following", "verified_followers"] as AudienceType[]
  ).filter((type) => audiences[type]?.length);
  if (!types.length) return <Timeline {...props} />;
  const selectedPeople =
    activeSection === "posts" ? undefined : audiences[activeSection] || [];
  const audienceCollection =
    activeSection === "posts"
      ? undefined
      : {
          ...collection,
          dataKind: "audience" as const,
          audienceType: activeSection,
          audienceOwner:
            collection.accountProfile?.username || collection.query,
          people: selectedPeople,
        };
  return audienceCollection ? (
    <AudiencePage collection={audienceCollection} copy={copy} locale={locale} />
  ) : (
    <Timeline
      {...props}
      onAudienceSelect={(type) => props.onAudienceSelect(type)}
    />
  );
}

function SearchEmpty({ query, copy }: { query: string; copy: Copy }) {
  return (
    <div className="search-empty">
      <h2>{copy.searchEmpty.title(query)}</h2>
      <p>{copy.searchEmpty.body}</p>
    </div>
  );
}

const profileExternalUrl = (collection: Collection) => {
  const username = (
    collection.accountProfile?.username ||
    collection.posts.find((post) => post.username)?.username ||
    ""
  )
    .trim()
    .replace(/^@/, "");
  if (/^[A-Za-z0-9_]{1,15}$/.test(username)) return `https://x.com/${username}`;
  const authorId = collection.posts
    .find((post) => post.authorId)
    ?.authorId?.trim();
  return authorId && /^\d+$/.test(authorId)
    ? `https://x.com/i/user/${authorId}`
    : "";
};

function CollectionHeroLegacy({
  collection,
  copy,
  locale,
  onProfileEdit,
  onAudienceSelect,
}: {
  collection: Collection;
  copy: Copy;
  locale: string;
  onProfileEdit: (collection: Collection, profile: Profile) => void;
  onAudienceSelect?: (type: AudienceType) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (collection.type !== "account")
    return (
      <div className="search-hero">
        <h1>{collectionDisplayTitle(collection)}</h1>
        <p>{copy.postCount(collection.posts.length, locale)}</p>
      </div>
    );
  const p = collection.accountProfile;
  const username =
    p?.username ||
    collection.posts.find((post) => post.username)?.username ||
    (/^@[\w_]+$/.test(collection.title) ? collection.title : "");
  const hasMeta = !!(p?.website || p?.location || p?.joinedAt);
  const followingCount =
    p?.followingCount ?? collection.audiences?.following?.length;
  const followersCount =
    p?.followersCount ?? collection.audiences?.followers?.length;
  const profileUrl = profileExternalUrl(collection);
  const avatar = (
    <img
      src={profileIconSrc(profileAvatarSrc(p))}
      alt=""
      onError={(e) => useDefaultProfileIcon(e.currentTarget)}
    />
  );
  return (
    <div className="profile">
      <div
        className="profile-cover"
        style={
          p?.headerImageUrl
            ? { backgroundImage: `url(${p.headerImageUrl})` }
            : undefined
        }
      />
      {profileUrl ? (
        <a
          className="profile-avatar profile-avatar-link"
          href={profileUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          {avatar}
        </a>
      ) : (
        <div className="profile-avatar">{avatar}</div>
      )}
      <button className="profile-edit-button" onClick={() => setEditing(true)}>
        {copy.profile.edit}
      </button>
      <h1>
        {p?.displayName ||
          collection.posts.find((post) => !isUnknownAuthorName(post.authorName))
            ?.authorName ||
          collection.title}
      </h1>
      {username && <p className="handle">@{username.replace(/^@/, "")}</p>}
      {p?.bio && <p className="bio">{renderPostText(p.bio)}</p>}
      {hasMeta && (
        <div className="profile-meta">
          {p?.location && (
            <span>
              <IconMapPin aria-hidden="true" />
              {p.location}
            </span>
          )}
          {p?.website && (() => {
            const rawUrl = p.website.trim();
            const href = /^https?:\/\//i.test(rawUrl)
              ? rawUrl
              : `https://${rawUrl}`;
            return (
              <a
                className="profile-meta-link"
                href={href}
                target="_blank"
                rel="noreferrer"
              >
                <IconLink aria-hidden="true" />
                {rawUrl.replace(/^https?:\/\//i, "")}
              </a>
            );
          })()}
          {p?.joinedAt && (
            <span>
              <IconCalendarTime aria-hidden="true" />
              {copy.joined(profileJoinedDateText(p.joinedAt, locale))}
            </span>
          )}
        </div>
      )}
      {(followingCount !== undefined || followersCount !== undefined) && (
        <div className="follow">
          {followingCount !== undefined && (
            <span className="follow-item">
              <b>{compact(followingCount, locale)}</b> {copy.following}
            </span>
          )}
          {followersCount !== undefined && (
            <span className="follow-item">
              <b>{compact(followersCount, locale)}</b> {copy.followers}
            </span>
          )}
        </div>
      )}
      {editing && (
        <ProfileEditDialog
          collection={collection}
          copy={copy}
          onSave={(profile) => {
            onProfileEdit(collection, profile);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function CollectionHero({
  collection,
  copy,
  locale,
  onProfileEdit,
  onAudienceSelect,
}: {
  collection: Collection;
  copy: Copy;
  locale: string;
  onProfileEdit: (collection: Collection, profile: Profile) => void;
  onAudienceSelect?: (type: AudienceType) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (collection.type !== "account")
    return (
      <div className="search-hero">
        <h1>{collectionDisplayTitle(collection)}</h1>
        <p>{copy.postCount(collection.posts.length, locale)}</p>
      </div>
    );
  const profile = collection.accountProfile;
  const username =
    profile?.username ||
    collection.posts.find((post) => post.username)?.username ||
    (/^@[\w_]+$/.test(collection.title) ? collection.title : "");
  const followingCount =
    profile?.followingCount ?? collection.audiences?.following?.length;
  const followersCount =
    profile?.followersCount ?? collection.audiences?.followers?.length;
  const profileUrl = profileExternalUrl(collection);
  const avatarUrl = collectionAvatarSrc(collection);
  const avatar = (
    <img
      src={profileIconSrc(avatarUrl)}
      alt=""
      onError={(event) =>
        useCollectionAvatarFallback(event.currentTarget, collection)
      }
    />
  );
  const followButton = (
    type: "followers" | "following",
    count: number | undefined,
    label: string,
  ) => {
    if (count === undefined) return null;
    return collection.audiences?.[type]?.length && onAudienceSelect ? (
      <button
        type="button"
        className="follow-item follow-link"
        onClick={() => onAudienceSelect(type)}
      >
        <b>{compact(count, locale)}</b> {label}
      </button>
    ) : (
      <span className="follow-item">
        <b>{compact(count, locale)}</b> {label}
      </span>
    );
  };
  const hasMeta = !!(
    profile?.website ||
    profile?.location ||
    profile?.joinedAt
  );
  return (
    <div className="profile">
      <div
        className="profile-cover"
        style={
          profile?.headerImageUrl
            ? { backgroundImage: `url(${profile.headerImageUrl})` }
            : undefined
        }
      />
      {profileUrl ? (
        <a
          className="profile-avatar profile-avatar-link"
          href={profileUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
        >
          {avatar}
        </a>
      ) : (
        <div className="profile-avatar">{avatar}</div>
      )}
      <button className="profile-edit-button" onClick={() => setEditing(true)}>
        {copy.profile.edit}
      </button>
      <h1>
        {profile?.displayName ||
          collection.posts.find((post) => !isUnknownAuthorName(post.authorName))
            ?.authorName ||
          collection.title}
      </h1>
      {username && <p className="handle">@{username.replace(/^@/, "")}</p>}
      {profile?.bio && <p className="bio">{renderPostText(profile.bio)}</p>}
      {hasMeta && (
        <div className="profile-meta">
          {profile?.location && (
            <span>
              <IconMapPin aria-hidden="true" />
              {profile.location}
            </span>
          )}
          {profile?.website && (() => {
            const rawUrl = profile.website.trim();
            const href = /^https?:\/\//i.test(rawUrl)
              ? rawUrl
              : `https://${rawUrl}`;
            return (
              <a
                className="profile-meta-link"
                href={href}
                target="_blank"
                rel="noreferrer"
              >
                <IconLink aria-hidden="true" />
                {rawUrl.replace(/^https?:\/\//i, "")}
              </a>
            );
          })()}
          {profile?.joinedAt && (
            <span>
              <IconCalendarTime aria-hidden="true" />
              {copy.joined(profileJoinedDateText(profile.joinedAt, locale))}
            </span>
          )}
        </div>
      )}
      {(followingCount !== undefined || followersCount !== undefined) && (
        <div className="follow">
          {followButton("following", followingCount, copy.following)}
          {followButton("followers", followersCount, copy.followers)}
        </div>
      )}
      {editing && (
        <ProfileEditDialog
          collection={collection}
          copy={copy}
          onSave={(nextProfile) => {
            onProfileEdit(collection, nextProfile);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function ProfileEditDialog({
  collection,
  copy,
  onSave,
  onCancel,
}: {
  collection: Collection;
  copy: Copy;
  onSave: (profile: Profile) => void;
  onCancel: () => void;
}) {
  const profile = collection.accountProfile;
  const fallbackName =
    profile?.displayName ||
    collection.posts.find((post) => !isUnknownAuthorName(post.authorName))
      ?.authorName ||
    collection.title;
  const [draft, setDraft] = useState<ProfileEditDraft>({
    displayName: fallbackName,
    bio: profile?.bio || "",
    customAvatarUrl: profileAvatarSrc(profile) || "",
    headerImageUrl: profile?.headerImageUrl || "",
  });
  const [error, setError] = useState("");
  const [editingMedia, setEditingMedia] = useState<{
    key: ProfileMediaEditTarget;
    url: string;
  } | null>(null);
  const [urlTarget, setUrlTarget] = useState<ProfileMediaEditTarget | null>(
    null,
  );
  const { closing, close } = useAnimatedClose(onCancel);
  useBodyScrollLock();
  const update = (key: keyof ProfileEditDraft, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));
  const openImageUrl = (key: ProfileMediaEditTarget) => {
    setError("");
    setUrlTarget(key);
  };
  const chooseImageUrl = (url: string) => {
    const trimmed = url.trim();
    if (!urlTarget || !isHttpUrl(trimmed)) {
      setError(copy.profile.imageFailed);
      return;
    }
    setEditingMedia({ key: urlTarget, url: trimmed });
    setUrlTarget(null);
  };
  const applyMedia = (url: string) => {
    if (!editingMedia) return;
    update(editingMedia.key, url);
    setEditingMedia(null);
  };
  const save = () =>
    onSave({
      displayName: draft.displayName.trim() || undefined,
      bio: draft.bio.trim() || undefined,
      customAvatarUrl: draft.customAvatarUrl || undefined,
      headerImageUrl: draft.headerImageUrl || undefined,
    });
  return (
    <div
      className={`profile-edit-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="profile-edit-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <section
        className="profile-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-edit-title"
      >
        <header>
          <button
            className="icon-button"
            onClick={close}
            aria-label={copy.cancel}
          >
            <X size={22} />
          </button>
          <h2 id="profile-edit-title">{copy.profile.edit}</h2>
          <button className="profile-save-button" onClick={save}>
            {copy.profile.save}
          </button>
        </header>
        <div
          className="profile-edit-cover"
          style={
            draft.headerImageUrl
              ? { backgroundImage: `url(${draft.headerImageUrl})` }
              : undefined
          }
        >
          <button
            type="button"
            className="profile-edit-image-action"
            onClick={() => openImageUrl("headerImageUrl")}
            aria-label={copy.profile.editImage}
          >
            <IconCameraPlus stroke={2} size={22} />
          </button>
          {draft.headerImageUrl && (
            <button
              type="button"
              className="profile-edit-image-action"
              onClick={() => update("headerImageUrl", "")}
              aria-label={copy.profile.removeImage}
            >
              <X size={22} />
            </button>
          )}
        </div>
        <button
          type="button"
          className="profile-edit-avatar"
          onClick={() => openImageUrl("customAvatarUrl")}
          aria-label={copy.profile.changePhoto}
        >
          <img
            src={profileIconSrc(draft.customAvatarUrl)}
            alt=""
            onError={(e) =>
              useProfileAvatarFallback(
                e.currentTarget,
                profile,
                draft.customAvatarUrl,
              )
            }
          />
          <span>
            <IconCameraPlus stroke={2} size={24} />
          </span>
        </button>
        {error && <p className="profile-edit-error">{error}</p>}
        <div className="profile-edit-fields">
          <label>
            <span>{copy.profile.name}</span>
            <input
              value={draft.displayName}
              onChange={(e) => update("displayName", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.profile.bio}</span>
            <textarea
              value={draft.bio}
              onChange={(e) => update("bio", e.target.value)}
            />
          </label>
        </div>
        {urlTarget && (
          <ImageUrlDialog
            copy={copy}
            initialValue={
              urlTarget === "customAvatarUrl"
                ? draft.customAvatarUrl
                : draft.headerImageUrl
            }
            onCancel={() => setUrlTarget(null)}
            onNext={chooseImageUrl}
          />
        )}
        {editingMedia && (
          <MediaEditDialog
            copy={copy}
            target={editingMedia.key}
            url={editingMedia.url}
            onBack={() => setEditingMedia(null)}
            onApply={applyMedia}
          />
        )}
      </section>
    </div>
  );
}

function ImageUrlDialog({
  copy,
  initialValue,
  onCancel,
  onNext,
}: {
  copy: Copy;
  initialValue: string;
  onCancel: () => void;
  onNext: (url: string) => void;
}) {
  useBodyScrollLock();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState("");
  const { closing, close } = useAnimatedClose(onCancel);
  const trimmed = value.trim();
  const valid = isHttpUrl(trimmed);
  const submit = () => {
    if (!valid) {
      setError(copy.profile.imageFailed);
      return;
    }
    setError("");
    onNext(trimmed);
  };
  return (
    <div
      className={`image-url-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="image-url-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <form
        className="image-url-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-url-title"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h2 id="image-url-title">{copy.profile.imageUrl}</h2>
        <label>
          <span>{copy.profile.imageUrl}</span>
          <input
            autoFocus
            inputMode="url"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
            }}
            placeholder={copy.profile.imageUrlPlaceholder}
          />
        </label>
        {error && <p className="image-url-error">{error}</p>}
        <div className="image-url-actions">
          <button type="button" className="confirm-cancel" onClick={close}>
            {copy.cancel}
          </button>
          <button type="submit" className="rename-save" disabled={!trimmed}>
            {copy.profile.next}
          </button>
        </div>
      </form>
    </div>
  );
}

function MediaEditDialog({
  copy,
  target,
  url,
  onBack,
  onApply,
}: {
  copy: Copy;
  target: ProfileMediaEditTarget;
  url: string;
  onBack: () => void;
  onApply: (url: string) => void;
}) {
  useBodyScrollLock();
  const [scale, setScale] = useState(1);
  const [corsEnabled, setCorsEnabled] = useState(true);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [imageAspect, setImageAspect] = useState(1);
  const imageRef = useRef<HTMLImageElement>(null);
  const cropRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const { closing, close } = useAnimatedClose(onBack);
  const isBanner = target === "headerImageUrl";
  const outputWidth = isBanner ? 1500 : 512;
  const outputHeight = isBanner ? 500 : 512;
  const cropAspect = outputWidth / outputHeight;
  const clampOffset = useCallback(
    (next: { x: number; y: number }, nextScale = scale) => {
      const crop = cropRef.current;
      if (!crop) return next;
      const rect = crop.getBoundingClientRect();
      const baseWidth =
        imageAspect > cropAspect ? rect.height * imageAspect : rect.width;
      const baseHeight =
        imageAspect > cropAspect ? rect.height : rect.width / imageAspect;
      const maxX = Math.max(0, (baseWidth * nextScale - rect.width) / 2);
      const maxY = Math.max(0, (baseHeight * nextScale - rect.height) / 2);
      return {
        x: Math.min(maxX, Math.max(-maxX, next.x)),
        y: Math.min(maxY, Math.max(-maxY, next.y)),
      };
    },
    [cropAspect, imageAspect, scale],
  );
  const updateScale = (nextScale: number) => {
    setScale(nextScale);
    setOffset((current) => clampOffset(current, nextScale));
  };
  const zoomByWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const delta = event.deltaY > 0 ? -0.08 : 0.08;
    updateScale(Math.min(3, Math.max(1, Number((scale + delta).toFixed(2)))));
  };
  const apply = () => {
    const image = imageRef.current;
    if (!image?.naturalWidth || !image.naturalHeight) {
      onApply(url);
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      onApply(url);
      return;
    }
    const baseScale = Math.max(
      outputWidth / image.naturalWidth,
      outputHeight / image.naturalHeight,
    );
    const drawWidth = image.naturalWidth * baseScale * scale;
    const drawHeight = image.naturalHeight * baseScale * scale;
    const cropRect = cropRef.current?.getBoundingClientRect();
    const drawOffsetX = cropRect?.width
      ? (offset.x * outputWidth) / cropRect.width
      : 0;
    const drawOffsetY = cropRect?.height
      ? (offset.y * outputHeight) / cropRect.height
      : 0;
    try {
      context.drawImage(
        image,
        (outputWidth - drawWidth) / 2 + drawOffsetX,
        (outputHeight - drawHeight) / 2 + drawOffsetY,
        drawWidth,
        drawHeight,
      );
      onApply(canvas.toDataURL("image/png"));
    } catch {
      onApply(url);
    }
  };
  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setCorsEnabled(true);
  }, [target, url]);
  const dialog = (
    <div
      className={`media-edit-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="media-edit-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <section
        className="media-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="media-edit-title"
      >
        <header>
          <button
            className="icon-button"
            onClick={close}
            aria-label={copy.detail.back}
          >
            <BackIcon />
          </button>
          <h2 id="media-edit-title">{copy.profile.mediaEdit}</h2>
          <button className="profile-save-button" onClick={apply}>
            {copy.profile.apply}
          </button>
        </header>
        <div className="media-edit-stage">
          <div
            ref={cropRef}
            className={`media-edit-crop ${isBanner ? "media-edit-crop-banner" : ""} ${dragging ? "is-dragging" : ""}`}
            onWheel={zoomByWheel}
          >
            <img
              ref={imageRef}
              className={
                imageAspect > cropAspect
                  ? "media-edit-fit-wide"
                  : "media-edit-fit-tall"
              }
              crossOrigin={corsEnabled ? "anonymous" : undefined}
              src={url}
              alt=""
              draggable={false}
              style={{
                left: `calc(50% + ${offset.x}px)`,
                top: `calc(50% + ${offset.y}px)`,
                transform: `translate(-50%, -50%) scale(${scale})`,
              }}
              onLoad={(event) =>
                setImageAspect(
                  event.currentTarget.naturalWidth /
                    Math.max(1, event.currentTarget.naturalHeight),
                )
              }
              onError={() => setCorsEnabled(false)}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                dragRef.current = {
                  pointerId: event.pointerId,
                  startX: event.clientX,
                  startY: event.clientY,
                  offsetX: offset.x,
                  offsetY: offset.y,
                };
                setDragging(true);
              }}
              onPointerMove={(event) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                setOffset(
                  clampOffset({
                    x: drag.offsetX + event.clientX - drag.startX,
                    y: drag.offsetY + event.clientY - drag.startY,
                  }),
                );
              }}
              onPointerUp={(event) => {
                if (dragRef.current?.pointerId === event.pointerId)
                  dragRef.current = null;
                setDragging(false);
              }}
              onPointerCancel={() => {
                dragRef.current = null;
                setDragging(false);
              }}
            />
          </div>
        </div>
        <div className="media-edit-controls">
          <label>
            <span>{copy.profile.imageSize}</span>
            <input
              type="range"
              min="1"
              max="3"
              step="0.01"
              value={scale}
              onChange={(event) => updateScale(Number(event.target.value))}
            />
          </label>
        </div>
      </section>
    </div>
  );
  return createPortal(dialog, document.body);
}

function PostMoreMenu({
  post,
  copy,
  fallbackUsername,
  onCopy,
}: {
  post: Post;
  copy: Copy;
  fallbackUsername?: string;
  onCopy: (value: string, message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const postData = JSON.stringify(post, null, 2);
  const close = () => setOpen(false);
  return (
    <div className="post-menu-wrap" onClick={(e) => e.stopPropagation()}>
      <button
        className="more"
        onClick={() => setOpen((v) => !v)}
        aria-label="more"
      >
        <Ellipsis size={18} />
      </button>
      {open && (
        <>
          <button
            className="post-menu-scrim"
            aria-label={copy.cancel}
            onClick={close}
          />
          <div className="post-menu" role="menu">
            <button
              role="menuitem"
              onClick={() => {
                onCopy(post.text, copy.postMenu.copiedText);
                close();
              }}
            >
              <CopyIcon size={19} /> {copy.postMenu.copyText}
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setDataOpen(true);
                close();
              }}
            >
              <FileText size={19} /> {copy.postMenu.viewData}
            </button>
          </div>
        </>
      )}
      {dataOpen && (
        <PostDataDialog
          copy={copy}
          data={postData}
          onCopy={() => onCopy(postData, copy.postMenu.copiedData)}
          onClose={() => setDataOpen(false)}
        />
      )}
    </div>
  );
}

function PostShareMenu({
  url,
  copy,
  onCopy,
}: {
  url: string;
  copy: Copy;
  onCopy: (value: string, message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  const toggle = () => {
    setOpen((current) => {
      const next = !current;
      if (next) {
        const rect = buttonRef.current?.getBoundingClientRect();
        const viewportHeight =
          window.visualViewport?.height ?? window.innerHeight;
        setOpenAbove(Boolean(rect && rect.bottom + 112 > viewportHeight));
      }
      return next;
    });
  };
  return (
    <span className="share-menu-wrap" onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        className="share-action"
        onClick={toggle}
        aria-label={copy.detail.open}
      >
        <PostShareIcon />
      </button>
      {open && (
        <>
          <button
            className="share-menu-scrim"
            aria-label={copy.cancel}
            onClick={close}
          />
          <div
            className={`share-menu ${openAbove ? "share-menu-above" : ""}`}
            role="menu"
          >
            <a
              role="menuitem"
              href={url}
              target="_blank"
              rel="noreferrer"
              onClick={close}
            >
              <ExternalLink size={19} /> {copy.postMenu.openUrl}
            </a>
            <button
              role="menuitem"
              onClick={() => {
                onCopy(url, copy.postMenu.copiedUrl);
                close();
              }}
            >
              <CopyIcon size={19} /> {copy.postMenu.copyUrl}
            </button>
          </div>
        </>
      )}
    </span>
  );
}

function PostDataDialog({
  copy,
  data,
  onCopy,
  onClose,
}: {
  copy: Copy;
  data: string;
  onCopy: () => void;
  onClose: () => void;
}) {
  useBodyScrollLock();
  const { closing, close } = useAnimatedClose(onClose);
  return (
    <div
      className={`post-data-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        className="post-data-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <section
        className="post-data-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="post-data-title"
      >
        <header>
          <button
            className="icon-button"
            onClick={close}
            aria-label={copy.cancel}
          >
            <X size={22} />
          </button>
          <h2 id="post-data-title">{copy.postMenu.dataTitle}</h2>
          <button className="post-data-copy" onClick={onCopy}>
            {copy.postMenu.copyData}
          </button>
        </header>
        <pre>{data}</pre>
      </section>
    </div>
  );
}

function ArticleCard({ post }: { post: Post }) {
  const article = postArticleInfo(post);
  const hero = articleHeroMedia(post);
  const title = article?.title || article?.url || "";
  const body = articleExcerpt(article?.body || postTextWithoutArticleUrl(post));
  if (!title && !body && !hero) return null;
  return (
    <div className="article-card">
      {hero && (
        <div className="article-card-image">
          <img src={hero.url} alt="" loading="lazy" decoding="async" />
          <span>X 記事</span>
        </div>
      )}
      <div className="article-card-body">
        {title && <h3>{title}</h3>}
        {body && <p>{body}</p>}
      </div>
    </div>
  );
}

function ExpandablePostText({
  text,
  urls,
  options,
}: {
  text: string;
  urls?: string[];
  options?: RenderPostTextOptions;
}) {
  const [expanded, setExpanded] = useState(false);
  const value = displayPostText(text);
  const lineCount = value.split(/\r?\n/).length;
  const expandable = Array.from(value).length > 140 && lineCount > 11;
  return (
    <>
      <p
        className={expandable && !expanded ? "post-text-collapsed" : undefined}
      >
        {renderPostText(text, urls, options)}
      </p>
      {expandable && !expanded && (
        <button
          className="post-show-more"
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setExpanded(true);
          }}
        >
          さらに表示
        </button>
      )}
    </>
  );
}

function PostCard({
  post,
  collection,
  copy,
  locale,
  avatarUrl,
  fallbackDisplayName,
  fallbackUsername,
  bookmarked,
  onBookmark,
  onDetail,
  onMediaOpen,
  onCopy,
}: {
  post: Post;
  collection?: Collection;
  copy: Copy;
  locale: string;
  avatarUrl?: string;
  fallbackDisplayName?: string;
  fallbackUsername?: string;
  bookmarked: boolean;
  onBookmark: (p: Post) => void;
  onDetail: (p: Post) => void;
  onMediaOpen: (post: Post, index: number) => void;
  onCopy: (value: string, message: string) => void;
}) {
  const repost = resolveRepostDisplay(
    post,
    collection,
    copy,
    fallbackDisplayName,
    fallbackUsername,
  );
  const displayAvatarUrl = repost ? repost.originalAvatarUrl : avatarUrl;
  const username = repost
    ? repost.originalUsername
    : post.username || fallbackUsername;
  if (!repost) registerPostAvatarFallbacks(post, avatarUrl);
  const authorName = repost
    ? repost.originalAuthorName
    : displayAuthorName(post, copy, fallbackDisplayName, fallbackUsername);
  const displayCreatedAt = repost ? repost.originalCreatedAt : post.createdAt;
  const baseText = repost ? repost.originalText : post.text;
  const replyingTo = repost ? "" : replyTargetUsername(post);
  const parentAvatarUrl = relatedPostAvatarUrl(
    post.repliedPost,
    post,
    avatarUrl,
    fallbackUsername,
  );
  const quoteAvatarUrl = relatedPostAvatarUrl(
    post.quotedPost,
    post,
    avatarUrl,
    fallbackUsername,
    displayAvatarUrl,
    username,
  );
  const quotedLinkedPost = findQuotedPostInCollection(
    post.quotedPost,
    collection,
    post,
    fallbackUsername,
  );
  const article = postArticleInfo(post);
  const visibleText = article ? postTextWithoutArticleUrl(post) : baseText;
  const visibleUrls = article
    ? urlsWithoutArticleUrl(post)
    : repost?.urls || post.urls;
  const displayMedia = repost?.media?.length ? repost.media : post.media;
  const visibleHashtags = hashtagsNotInText(visibleText, post.hashtags);
  const replyMentionPrefix = replyingTo
    ? `@${replyingTo.replace(/^@/, "").toLowerCase()}`
    : "";
  const textHasReplyMention = Boolean(
    replyMentionPrefix &&
    visibleText.trimStart().toLowerCase().startsWith(replyMentionPrefix),
  );
  const showReplyNotice = Boolean(replyingTo && !textHasReplyMention);
  const replyCount = repost ? repost.replyCount : post.replyCount;
  const repostCount = repost ? repost.repostCount : post.repostCount;
  const likeCount = repost ? repost.likeCount : post.likeCount;
  const viewCount = repost ? repost.viewCount : post.viewCount;
  const repostProfileUrl = repost?.originalUsername
    ? `https://x.com/${encodeURIComponent(repost.originalUsername.replace(/^@/, ""))}`
    : "";
  const avatarElement = repostProfileUrl ? (
    <a
      className="avatar avatar-link"
      href={repostProfileUrl}
      target="_blank"
      rel="noreferrer"
      aria-label={`@${repost!.originalUsername.replace(/^@/, "")}`}
      onClick={(e) => e.stopPropagation()}
    >
      <img
        src={profileIconSrc(displayAvatarUrl)}
        alt=""
        onError={(e) => useDefaultProfileIcon(e.currentTarget)}
      />
    </a>
  ) : (
    <div className="avatar" onClick={(e) => e.stopPropagation()}>
      <img
        src={profileIconSrc(displayAvatarUrl)}
        alt=""
        onError={(e) => useDefaultProfileIcon(e.currentTarget)}
      />
    </div>
  );
  const currentPost = (
    <div className="reply-child-row">
      {avatarElement}
      <div className="post-body">
        <div className="post-top">
          <b>{authorName}</b>
          {username && <span>@{username.replace(/^@/, "")}</span>}
          <span>· {dateText(displayCreatedAt, locale)}</span>
          <PostMoreMenu
            post={post}
            copy={copy}
            fallbackUsername={username}
            onCopy={onCopy}
          />
        </div>
        {showReplyNotice && (
          <ReplyToNotice username={replyingTo!} locale={locale} />
        )}
        {visibleText && (
          <ExpandablePostText
            text={visibleText}
            urls={visibleUrls}
            options={{
              hideTrailingShortUrls: Boolean(
                displayMedia?.length || post.quotedPost,
              ),
              hideStatusUrls: Boolean(post.quotedPost),
            }}
          />
        )}
        {visibleHashtags.length ? (
          <div className="hashtags">
            {visibleHashtags.map((h) => (
              <span key={h}>#{h.replace(/^#/, "")}</span>
            ))}
          </div>
        ) : null}
        {article ? (
          <ArticleCard post={post} />
        ) : displayMedia?.length ? (
          <MediaGrid
            media={displayMedia}
            copy={copy}
            postUrl={postCanonicalUrl(post, username || fallbackUsername)}
            onMediaOpen={(index) =>
              onMediaOpen(
                displayMedia === post.media
                  ? post
                  : { ...post, media: displayMedia },
                index,
              )
            }
          />
        ) : null}
        {post.quotedPost && (
          <QuotedPostCard
            post={post.quotedPost}
            copy={copy}
            locale={locale}
            avatarUrl={quoteAvatarUrl}
            linkedPost={quotedLinkedPost}
            onDetail={onDetail}
          />
        )}
        <div className="post-actions">
          <span>
            <PostActionIcon name="reply" /> {compactNonZero(replyCount, locale)}
          </span>
          <span>
            <PostActionIcon name="retweet" />{" "}
            {compactNonZero(repostCount, locale)}
          </span>
          <span>
            <PostActionIcon name="like" /> {compactNonZero(likeCount, locale)}
          </span>
          <span>
            <PostActionIcon name="impression" /> {compact(viewCount, locale)}
          </span>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onBookmark(post);
            }}
            className={bookmarked ? "marked" : ""}
            aria-label={copy.nav.bookmarks}
          >
            <PostBookmarkIcon marked={bookmarked} />
          </button>
        </div>
      </div>
    </div>
  );
  return (
    <article
      className={`post ${post.repliedPost ? "thread-post" : ""} ${repost ? "repost-post" : ""}`}
      onClick={() => onDetail(post)}
    >
      {repost && <RepostNotice name={repost.reposterName} locale={locale} />}
      {post.repliedPost && (
        <ReplyParentPost
          post={post.repliedPost}
          copy={copy}
          locale={locale}
          avatarUrl={parentAvatarUrl}
        />
      )}
      {currentPost}
    </article>
  );
}

function CollectionListLegacy({
  collections,
  copy,
  locale,
  onSelect,
  onRename,
  onDelete,
  onImport,
}: {
  collections: Collection[];
  copy: Copy;
  locale: string;
  onSelect: (c: Collection) => void;
  onRename: (c: Collection) => void;
  onDelete: (c: Collection) => void;
  onImport: () => void;
}) {
  return (
    <section className="screen list-screen">
      {collections.length ? (
        (["account", "keyword", "hashtag"] as CollectionType[]).map((type) => {
          const group = collections.filter((c) => c.type === type);
          return group.length ? (
            <div className="collection-group" key={type}>
              <small>{copy.labels[type].toUpperCase()}</small>
              {group.map((c) => (
                <div key={c.id} className="collection-row">
                  <button
                    className="collection-main"
                    onClick={() => onSelect(c)}
                  >
                    <div className="collection-icon">
                      <CollectionAvatarIcon collection={c} />
                    </div>
                    <span>
                      <b>{collectionDisplayTitle(c)}</b>
                      <em>{copy.postCount(c.posts.length, locale)}</em>
                    </span>
                    <ChevronLeft size={18} className="arrow" />
                  </button>
                  <div className="collection-actions">
                    <button
                      className="collection-rename"
                      onClick={() => onRename(c)}
                    >
                      {copy.renameCollection}
                    </button>
                    <button
                      className="collection-delete"
                      onClick={() => onDelete(c)}
                    >
                      {copy.settings.delete}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null;
        })
      ) : (
        <EmptyState copy={copy} onImport={onImport} />
      )}
    </section>
  );
}
function CollectionList({
  collections,
  copy,
  locale,
  onSelect,
  onRename,
  onDelete,
  onImport,
}: {
  collections: Collection[];
  copy: Copy;
  locale: string;
  onSelect: (c: Collection) => void;
  onRename: (c: Collection) => void;
  onDelete: (c: Collection) => void;
  onImport: () => void;
}) {
  const normalCollections = collections.filter(
    (collection) => collection.dataKind !== "audience",
  );
  const groups: { key: string; label: string; items: Collection[] }[] = (
    ["account", "keyword", "hashtag"] as CollectionType[]
  ).map((type) => ({
    key: type,
    label: copy.labels[type].toUpperCase(),
    items: normalCollections.filter((collection) => collection.type === type),
  }));
  const audienceItems = collections.filter(
    (collection) => collection.dataKind === "audience",
  );
  if (audienceItems.length)
    groups.unshift({
      key: "audience",
      label: copy.import.audienceListGroup.toUpperCase(),
      items: audienceItems,
    });
  return (
    <section className="screen list-screen">
      {collections.length ? (
        groups.map((group) =>
          group.items.length ? (
            <div className="collection-group" key={group.key}>
              <small>{group.label}</small>
              {group.items.map((collection) => (
                <div key={collection.id} className="collection-row">
                  <button
                    className="collection-main"
                    onClick={() => onSelect(collection)}
                  >
                    <div className="collection-icon">
                      <CollectionAvatarIcon collection={collection} />
                    </div>
                    <span>
                      <b>{collectionDisplayTitle(collection)}</b>
                      <em>{collectionCountLabel(collection, copy, locale)}</em>
                    </span>
                    <ChevronLeft size={18} className="arrow" />
                  </button>
                  <div className="collection-actions">
                    <button
                      className="collection-rename"
                      onClick={() => onRename(collection)}
                    >
                      {copy.renameCollection}
                    </button>
                    <button
                      className="collection-delete"
                      onClick={() => onDelete(collection)}
                    >
                      {copy.settings.delete}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null,
        )
      ) : (
        <EmptyState copy={copy} onImport={onImport} />
      )}
    </section>
  );
}

function Bookmarks({
  items,
  copy,
  locale,
  query,
  bookmarks,
  onBookmark,
  onDetail,
  onMediaOpen,
  onCopy,
}: {
  items: { post: Post; collection: Collection }[];
  copy: Copy;
  locale: string;
  query: string;
  bookmarks: string[];
  onBookmark: (p: Post) => void;
  onDetail: (p: Post, collection: Collection) => void;
  onMediaOpen: (post: Post, collection: Collection, index: number) => void;
  onCopy: (value: string, message: string) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(timelinePageSize);
  const deferredQuery = useDeferredValue(query);
  const parsedQuery = useMemo(
    () => parseSearchQuery(deferredQuery),
    [deferredQuery],
  );
  const bookmarkSet = useMemo(() => new Set(bookmarks), [bookmarks]);
  const hasQuery = deferredQuery.trim().length > 0;
  const searchableItems = useMemo(
    () =>
      hasQuery
        ? items.map((item) => ({
            ...item,
            haystack: normalizeSearchText(
              postSearchText(
                item.post,
                item.collection.type,
                item.collection.accountProfile?.username,
              ),
            ),
          }))
        : [],
    [hasQuery, items],
  );
  const filtered = useMemo(
    () =>
      hasQuery
        ? searchableItems.filter(
            (item) =>
              matchesParsedSearch(item.haystack, parsedQuery) &&
              matchesParsedSearchCommands(item.post, parsedQuery),
          )
        : items,
    [hasQuery, searchableItems, items, parsedQuery],
  );
  useEffect(() => setVisibleCount(timelinePageSize), [deferredQuery, items]);
  useEffect(() => {
    if (visibleCount >= filtered.length) return;
    const loadMore = () => {
      const distance =
        document.documentElement.scrollHeight -
        window.innerHeight -
        window.scrollY;
      if (distance < 900)
        setVisibleCount((count) =>
          Math.min(count + timelinePageSize, filtered.length),
        );
    };
    loadMore();
    window.addEventListener("scroll", loadMore, { passive: true });
    return () => window.removeEventListener("scroll", loadMore);
  }, [filtered.length, visibleCount]);
  return (
    <section className="screen">
      <div className="bookmark-count">
        {copy.postCount(filtered.length, locale)}
      </div>
      {filtered.slice(0, visibleCount).map(({ post, collection }) => (
        <PostCard
          key={post.id}
          post={post}
          collection={collection}
          copy={copy}
          locale={locale}
          avatarUrl={postAvatarSrc(
            collection.accountProfile,
            post,
            collection.accountProfile?.username,
          )}
          fallbackDisplayName={
            collection.accountProfile?.displayName || collection.title
          }
          fallbackUsername={collection.accountProfile?.username}
          bookmarked={bookmarkSet.has(post.id)}
          onBookmark={onBookmark}
          onDetail={(post) => onDetail(post, collection)}
          onMediaOpen={(post, index) => onMediaOpen(post, collection, index)}
          onCopy={onCopy}
        />
      ))}
      {visibleCount < filtered.length && (
        <div className="timeline-loading more-loading">
          <span />
        </div>
      )}
      {!filtered.length && <div className="no-posts">{copy.savedEmpty}</div>}
    </section>
  );
}

function AudiencePageLegacyOld({
  collection,
  copy,
  locale,
}: {
  collection: Collection;
  copy: Copy;
  locale: string;
}) {
  const [search, setSearch] = useState("");
  const users = collection.people || [];
  const needle = search.trim().replace(/^@/, "").toLocaleLowerCase();
  const filtered = users.filter(
    (user) =>
      !needle ||
      `${user.name} ${user.username} ${user.bio || ""}`
        .toLocaleLowerCase()
        .includes(needle),
  );
  return (
    <section className="screen audience-screen">
      <div className="audience-toolbar">
        <span>
          {numberText(filtered.length, locale)} {copy.import.audienceUsers}
        </span>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={copy.import.audienceSearch}
          aria-label={copy.import.audienceSearch}
        />
      </div>
      {filtered.length ? (
        <div className="audience-list">
          {filtered.map((user, index) => (
            <article
              className="audience-user"
              key={user.id || user.username || index}
            >
              <img
                src={profileIconSrc(user.profileImageUrl)}
                alt=""
                loading="lazy"
                onError={(event) =>
                  useAudienceProfileIcon(event.currentTarget, user)
                }
              />
              <div className="audience-user-info">
                <div className="audience-user-heading">
                  <b>{user.name || user.username || "—"}</b>
                  {user.verified && (
                    <span className="audience-verified" aria-label="Verified">
                      ✓
                    </span>
                  )}
                  <span>@{user.username.replace(/^@/, "")}</span>
                </div>
                {user.bio && <p>{user.bio}</p>}
                <div className="audience-user-meta">
                  {user.location && <span>{user.location}</span>}
                  {user.followersCount !== undefined && (
                    <span>
                      {numberText(user.followersCount, locale)} ·{" "}
                      {copy.import.audienceFollowers}
                    </span>
                  )}
                  {user.followingCount !== undefined && (
                    <span>
                      {numberText(user.followingCount, locale)} ·{" "}
                      {copy.import.audienceFollowing}
                    </span>
                  )}
                </div>
              </div>
              <a
                className="audience-open"
                href={
                  user.profileUrl ||
                  `https://x.com/${user.username.replace(/^@/, "")}`
                }
                target="_blank"
                rel="noreferrer"
                aria-label={`@${user.username}`}
              >
                <ExternalLink size={18} />
              </a>
            </article>
          ))}
        </div>
      ) : (
        <div className="no-posts">{copy.import.audienceEmpty}</div>
      )}
    </section>
  );
}

function AudiencePageLegacy({
  collection,
  copy,
  locale,
}: {
  collection: Collection;
  copy: Copy;
  locale: string;
}) {
  const users = collection.people || [];
  return (
    <section className="screen audience-screen">
      {users.length ? (
        <div className="audience-list">
          {users.map((user, index) => (
            <article
              className="audience-user"
              key={user.id || user.username || index}
            >
              <img
                src={profileIconSrc(user.profileImageUrl)}
                alt=""
                loading="lazy"
                onError={(event) =>
                  useAudienceProfileIcon(event.currentTarget, user)
                }
              />
              <div className="audience-user-info">
                <div className="audience-user-heading">
                  <b>{user.name || user.username || "—"}</b>
                  {user.verified && (
                    <span className="audience-verified" aria-label="Verified">
                      ✓
                    </span>
                  )}
                  <span>@{user.username.replace(/^@/, "")}</span>
                </div>
                {user.bio && <p>{user.bio}</p>}
                <div className="audience-user-meta">
                  {user.location && <span>{user.location}</span>}
                  {user.followersCount !== undefined && (
                    <span>
                      {numberText(user.followersCount, locale)} ·{" "}
                      {copy.import.audienceFollowers}
                    </span>
                  )}
                  {user.followingCount !== undefined && (
                    <span>
                      {numberText(user.followingCount, locale)} ·{" "}
                      {copy.import.audienceFollowing}
                    </span>
                  )}
                </div>
              </div>
              <a
                className="audience-open"
                href={
                  user.profileUrl ||
                  `https://x.com/${user.username.replace(/^@/, "")}`
                }
                target="_blank"
                rel="noreferrer"
                aria-label={`@${user.username}`}
              >
                <ExternalLink size={18} />
              </a>
            </article>
          ))}
        </div>
      ) : (
        <div className="no-posts">{copy.import.audienceEmpty}</div>
      )}
    </section>
  );
}

function AudiencePage({
  collection,
  copy,
  locale,
}: {
  collection: Collection;
  copy: Copy;
  locale: string;
}) {
  const users = collection.people || [];
  return (
    <section className="screen audience-screen">
      {users.length ? (
        <div className="audience-list">
          {users.map((user, index) => {
            const handleName = user.username.replace(/^@/, "");
            const profileUrl =
              user.profileUrl ||
              (handleName
                ? `https://x.com/${encodeURIComponent(handleName)}`
                : "");
            return (
              <article
                className="audience-user"
                key={user.id || user.username || index}
              >
                <img
                  src={profileIconSrc(user.profileImageUrl)}
                  alt=""
                  loading="lazy"
                  onError={(event) =>
                    useAudienceProfileIcon(event.currentTarget, user)
                  }
                />
                <div className="audience-user-info">
                  <div className="audience-user-heading">
                    <b>{user.name || user.username || "—"}</b>
                    {user.protected && (
                      <span
                        className="audience-protected"
                        aria-label="Protected"
                      >
                        <IconLockFilled size={14} aria-hidden="true" />
                      </span>
                    )}
                    {user.verified && (
                      <span className="audience-verified" aria-label="Verified">
                        ✓
                      </span>
                    )}
                  </div>
                  {profileUrl ? (
                    <a
                      className="audience-handle"
                      href={profileUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      @{handleName}
                    </a>
                  ) : (
                    <span className="audience-handle">@{handleName}</span>
                  )}
                  {user.bio && (
                    <p>
                      {renderProfileMentions(
                        user.bio,
                        `audience-${user.id || user.username}`,
                      )}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="no-posts">{copy.import.audienceEmpty}</div>
      )}
    </section>
  );
}

function TwtoruFetchView({
  appLanguage,
  existingCollections,
  onImport,
  onToast,
}: {
  appLanguage: AppLanguage;
  existingCollections: Collection[];
  onImport: (
    files: File[],
    choice?: CollectionType,
    title?: string,
    targetCollectionId?: string,
    audienceType?: AudienceType,
    audienceOwner?: string,
    options?: { stayOnView?: boolean },
  ) => Promise<void>;
  onToast: (message: string) => void;
}) {
  const isJa = appLanguage === "ja";
  const apiBase = "http://127.0.0.1:8092";
  const introHiddenKey = "x-archive-twtoru-intro-hidden";
  const [showIntro, setShowIntro] = useState(
    () => load<boolean>(introHiddenKey, false) !== true,
  );
  const [dontShowAgain, setDontShowAgain] = useState(false);
  type FetchMode = "account" | "search" | "follow";
  type RelationType = "following" | "followers";
  type TwtoruState = {
    running: boolean;
    status: string;
    logs: string[];
    last_output: string;
    done: boolean;
  };
  type TwtoruAccount = {
    username: string;
    active?: boolean;
    error_msg?: string | null;
  };
  const [connected, setConnected] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const [mode, setMode] = useState<FetchMode>("account");
  const [value, setValue] = useState("");
  const [relation, setRelation] = useState<RelationType>("following");
  const [limit, setLimit] = useState("1000");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [autoImport, setAutoImport] = useState(true);
  const [targetCollectionId, setTargetCollectionId] = useState("");
  useEffect(() => {
    if (mode === "search") return;
    const targetHandle = value.trim().replace(/^@/, "").toLowerCase();
    if (!targetHandle) return;
    const matched = existingCollections.find((collection) => {
      if (collection.type !== "account") return false;
      const profileHandle = (collection.accountProfile?.username || "")
        .trim()
        .replace(/^@/, "")
        .toLowerCase();
      const queryHandle = (collection.query || "")
        .trim()
        .replace(/^@/, "")
        .toLowerCase();
      return profileHandle === targetHandle || queryHandle === targetHandle;
    });
    setTargetCollectionId(matched ? matched.id : "");
  }, [mode, value, existingCollections]);
  const usernameHistoryKey = "x-archive-twtoru-username-history";
  const [usernameHistory, setUsernameHistory] = useState<string[]>(() =>
    load<string[]>(usernameHistoryKey, []),
  );
  const rememberUsername = (raw: string) => {
    const clean = raw.trim().replace(/^@/, "");
    if (!clean) return;
    setUsernameHistory((prev) => {
      const next = [
        clean,
        ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 15);
      saveJson(usernameHistoryKey, next);
      return next;
    });
  };
  const removeUsernameHistory = (target: string) => {
    setUsernameHistory((prev) => {
      const next = prev.filter((item) => item !== target);
      saveJson(usernameHistoryKey, next);
      return next;
    });
  };
  const searchHistoryKey = "x-archive-twtoru-search-history";
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    load<string[]>(searchHistoryKey, []),
  );
  const rememberSearchQuery = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setSearchHistory((prev) => {
      const next = [
        clean,
        ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 15);
      saveJson(searchHistoryKey, next);
      return next;
    });
  };
  const removeSearchHistory = (target: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((item) => item !== target);
      saveJson(searchHistoryKey, next);
      return next;
    });
  };
  const [outputInfo, setOutputInfo] = useState<{
    exists: boolean;
    count: number;
    has_state: boolean;
    has_recheck_state: boolean;
  }>({ exists: false, count: 0, has_state: false, has_recheck_state: false });
  const [state, setState] = useState<TwtoruState>({
    running: false,
    status: isJa ? "待機中" : "Idle",
    logs: [],
    last_output: "",
    done: false,
  });
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [accounts, setAccounts] = useState<TwtoruAccount[]>([]);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [newAlias, setNewAlias] = useState("");
  const [newCookies, setNewCookies] = useState("");
  type TwtoruHistoryEntry = {
    id?: string;
    mode?: string;
    relation?: string;
    status?: string;
    query?: string;
    output?: string;
    timestamp?: string;
    count?: number;
    limit?: number;
    recheck?: boolean;
    start?: string;
    end?: string;
    message?: string;
    target_collection_id?: string;
    logs?: string[];
  };
  const [history, setHistory] = useState<TwtoruHistoryEntry[]>([]);
  const [expandedHistoryLogId, setExpandedHistoryLogId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const importedOutputsKey = "x-archive-twtoru-imported";
  const normalizeOutputKey = (path: string) =>
    path.trim().replaceAll("\\", "/").toLowerCase();
  const [importedOutputs, setImportedOutputs] = useState<
    Record<string, number>
  >(() => load<Record<string, number>>(importedOutputsKey, {}));
  useEffect(() => {
    const syncImported = () => {
      setImportedOutputs(load<Record<string, number>>(importedOutputsKey, {}));
    };
    window.addEventListener("twview-twtoru-imported", syncImported);
    return () =>
      window.removeEventListener("twview-twtoru-imported", syncImported);
  }, []);
  const markOutputImported = useCallback(
    (outputPath: string, count?: number) => {
      const key = normalizeOutputKey(outputPath);
      if (!key) return;
      setImportedOutputs((prev) => {
        const next = {
          ...prev,
          [key]: typeof count === "number" ? count : (prev[key] ?? -1),
        };
        saveJson(importedOutputsKey, next);
        return next;
      });
    },
    [],
  );
  const isOutputAlreadyImported = (outputPath?: string, count?: number) => {
    if (!outputPath) return false;
    const key = normalizeOutputKey(outputPath);
    if (!(key in importedOutputs)) return false;
    const saved = importedOutputs[key];
    if (saved < 0) return false;
    if (typeof count === "number") return saved === count;
    return true;
  };
  const [importedResultKey, setImportedResultKey] = useState("");
  type TwtoruScheduleEntry = {
    id: string;
    enabled: boolean;
    mode: string;
    value: string;
    output: string;
    relation?: string;
    limit?: number;
    target_collection_id?: string;
    schedule_type?: "interval" | "daily";
    interval_minutes: number;
    run_time?: string;
    interval_days?: number;
    last_run_at?: string;
    last_status?: string;
    last_message?: string;
    last_logs?: string[];
    next_run_at?: string;
  };
  const [schedules, setSchedules] = useState<TwtoruScheduleEntry[]>([]);
  const [expandedScheduleLogId, setExpandedScheduleLogId] = useState<string | null>(null);
  const [schedulesOpen, setSchedulesOpen] = useState(false);
  const [scheduleType, setScheduleType] = useState<"interval" | "daily">("interval");
  const [scheduleIntervalValue, setScheduleIntervalValue] = useState("1");
  const [scheduleIntervalUnit, setScheduleIntervalUnit] = useState<"minutes" | "hours">("hours");
  const [scheduleRunTime, setScheduleRunTime] = useState("09:00");
  const [scheduleIntervalDays, setScheduleIntervalDays] = useState("1");
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const lastAutoImportedRef = useRef("");
  const pendingMetaRef = useRef<{
    mode: FetchMode;
    value: string;
    relation: RelationType;
  } | null>(null);
  const logRef = useRef<HTMLPreElement | null>(null);

  const defaultOutputPath = (m: FetchMode, v: string, rel: RelationType) => {
    const clean = v.trim().replace(/^@/, "");
    if (m === "account") return `data/accounts/${clean || "user"}_tweets.jsonl`;
    if (m === "follow") return `data/${rel}/${clean || "user"}_${rel}.jsonl`;
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    return `data/search/search_${stamp}.jsonl`;
  };

  const fetchJson = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const response = await fetch(`${apiBase}${path}`, {
        cache: "no-store",
        ...init,
      });
      if (!response.ok) {
        let detail = `${response.status}`;
        try {
          const body = (await response.json()) as { detail?: string };
          if (body?.detail) detail = body.detail;
        } catch {
          /* ignore */
        }
        throw new Error(detail);
      }
      return (await response.json()) as T;
    },
    [],
  );

  const inferMetaFromOutputPath = (
    outputPath: string,
  ): { mode: FetchMode; value: string; relation: RelationType } => {
    const normalized = outputPath.trim().replaceAll("\\", "/");
    const fileName = normalized.split("/").pop() || "";
    const followingMatch =
      /\/following\/(.+?)_following\.jsonl$/i.exec(normalized) ||
      /^(.+?)_following\.jsonl$/i.exec(fileName);
    if (followingMatch) {
      return {
        mode: "follow",
        value: followingMatch[1],
        relation: "following",
      };
    }
    const followersMatch =
      /\/followers\/(.+?)_followers\.jsonl$/i.exec(normalized) ||
      /^(.+?)_followers\.jsonl$/i.exec(fileName);
    if (followersMatch) {
      return {
        mode: "follow",
        value: followersMatch[1],
        relation: "followers",
      };
    }
    if (/\/search\//i.test(normalized)) {
      return { mode: "search", value: "", relation: "following" };
    }
    return { mode: "account", value: "", relation: "following" };
  };

  const importFromOutput = useCallback(
    async (
      outputPath: string,
      meta?: {
        mode: FetchMode;
        value: string;
        relation: RelationType;
        count?: number;
        targetCollectionId?: string;
        stayOnView?: boolean;
      },
    ): Promise<boolean> => {
      if (!outputPath) return false;
      setImporting(true);
      setError("");
      try {
        const response = await fetch(
          `${apiBase}/api/output-file?path=${encodeURIComponent(outputPath)}&_t=${Date.now()}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          let detail = isJa
            ? `ファイル読み込みに失敗しました (${response.status})`
            : `Failed to load file (${response.status})`;
          try {
            const body = (await response.json()) as { detail?: string };
            if (body?.detail) detail = body.detail;
          } catch {
            /* ignore */
          }
          throw new Error(detail);
        }
        const text = await response.text();
        const lineCount = text.split(/\r?\n/).filter(Boolean).length;
        const fileName = outputPath.split(/[/\\]/).pop() || "twtoru.jsonl";
        const file = new File([text], fileName, {
          type: "application/x-ndjson",
        });
        const resolved = meta ?? inferMetaFromOutputPath(outputPath);
        const effectiveTargetId =
          meta?.targetCollectionId || targetCollectionId || "";
        const chosenTarget = effectiveTargetId
          ? existingCollections.find((c) => c.id === effectiveTargetId)
          : undefined;
        if (resolved.mode === "follow") {
          const owner =
            resolved.value.trim().replace(/^@/, "") ||
            chosenTarget?.accountProfile?.username?.trim().replace(/^@/, "") ||
            "";
          await onImport(
            [file],
            "account",
            owner ? `@${owner}` : undefined,
            effectiveTargetId || undefined,
            resolved.relation,
            owner,
            meta?.stayOnView ? { stayOnView: true } : undefined,
          );
        } else if (resolved.mode === "search") {
          await onImport(
            [file],
            chosenTarget?.type || "keyword",
            resolved.value.trim() || undefined,
            effectiveTargetId || undefined,
            undefined,
            undefined,
            meta?.stayOnView ? { stayOnView: true } : undefined,
          );
        } else {
          await onImport(
            [file],
            chosenTarget?.type || "account",
            undefined,
            effectiveTargetId || undefined,
            undefined,
            undefined,
            meta?.stayOnView ? { stayOnView: true } : undefined,
          );
        }
        markOutputImported(
          outputPath,
          typeof meta?.count === "number" ? meta.count : lineCount,
        );
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setImporting(false);
      }
    },
    [
      isJa,
      onImport,
      markOutputImported,
      targetCollectionId,
      existingCollections,
    ],
  );

  const loadAccounts = useCallback(async () => {
    try {
      const list = await fetchJson<TwtoruAccount[]>("/api/accounts");
      setAccounts(Array.isArray(list) ? list : []);
    } catch {
      /* ignore */
    }
  }, [fetchJson]);

  const loadHistory = useCallback(async () => {
    try {
      const list = await fetchJson<TwtoruHistoryEntry[]>("/api/history");
      setHistory(Array.isArray(list) ? list : []);
    } catch {
      /* ignore */
    }
  }, [fetchJson]);

  const loadSchedules = useCallback(async () => {
    try {
      const list = await fetchJson<TwtoruScheduleEntry[]>("/api/schedules");
      setSchedules(Array.isArray(list) ? list : []);
    } catch {
      /* ignore */
    }
  }, [fetchJson]);

  const loadTwtoruSettings = useCallback(async () => {
    try {
      const data = await fetchJson<{ background_enabled?: boolean }>(
        "/api/settings",
      );
      setBackgroundEnabled(Boolean(data?.background_enabled));
    } catch {
      /* ignore */
    }
  }, [fetchJson]);

  const toggleBackgroundEnabled = async (next: boolean) => {
    setBackgroundEnabled(next);
    try {
      await fetchJson("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ background_enabled: next }),
      });
      onToast(
        next
          ? isJa
            ? "バックグラウンド実行を有効にしました"
            : "Background mode enabled"
          : isJa
            ? "バックグラウンド実行を無効にしました"
            : "Background mode disabled",
      );
    } catch (err) {
      setBackgroundEnabled(!next);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const addScheduleFromForm = async () => {
    const trimmed = value.trim();
    if (!trimmed) {
      setError(
        isJa
          ? "ユーザー名または検索語を入力してください"
          : "Enter a username or search query",
      );
      return;
    }
    setError("");
    try {
      const rawInterval = Math.max(1, Number(scheduleIntervalValue) || 1);
      const intervalMinutes =
        scheduleIntervalUnit === "hours"
          ? rawInterval * 60
          : Math.max(5, rawInterval);
      await fetchJson("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          value: trimmed,
          output: defaultOutputPath(mode, trimmed, relation),
          relation,
          limit: Number(limit) > 0 ? Math.floor(Number(limit)) : 1000,
          target_collection_id: targetCollectionId || "",
          schedule_type: scheduleType,
          interval_minutes: intervalMinutes,
          run_time: scheduleRunTime || "09:00",
          interval_days: Math.max(1, Number(scheduleIntervalDays) || 1),
        }),
      });
      await loadSchedules();
      setSchedulesOpen(true);
      onToast(isJa ? "定期実行を登録しました" : "Schedule added");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleSchedule = async (item: TwtoruScheduleEntry) => {
    try {
      await fetchJson(`/api/schedules/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !item.enabled }),
      });
      await loadSchedules();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteSchedule = async (id: string) => {
    try {
      await fetchJson(`/api/schedules/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSchedules();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteHistoryItem = async (id?: string) => {
    if (!id) return;
    try {
      await fetchJson(`/api/history/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearHistoryAll = async () => {
    try {
      await fetchJson("/api/history/clear", { method: "POST" });
      await loadHistory();
      onToast(isJa ? "取得履歴を削除しました" : "History cleared");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const checkConnection = useCallback(async () => {
    setConnected("checking");
    setError("");
    try {
      await fetchJson("/api/config");
      const current = await fetchJson<TwtoruState>("/api/state");
      setState(current);
      setConnected("online");
      void loadAccounts();
      void loadHistory();
      void loadSchedules();
      void loadTwtoruSettings();
    } catch {
      setConnected("offline");
    }
  }, [fetchJson, loadAccounts, loadHistory]);

  useEffect(() => {
    if (connected === "online" && state.done && !state.running) {
      void loadHistory();
    }
  }, [connected, state.done, state.running, loadHistory]);

  const attemptedAutoImportIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (connected !== "online" || !autoImport || importing || state.running)
      return;
    const seenOutputs = new Set<string>();
    const importedIds = new Set(
      load<string[]>("x-archive-twtoru-imported-ids", []),
    );
    let pendingTargetId = "";
    const pending = history.find((item) => {
      if (item.status !== "done" || !item.output) return false;
      const key = normalizeOutputKey(item.output);
      if (seenOutputs.has(key)) return false;
      seenOutputs.add(key);
      const normalizedQuery = normalizeHandle(item.query);
      const targetById = item.target_collection_id
        ? existingCollections.find((c) => c.id === item.target_collection_id)
        : undefined;
      const matchedTarget =
        targetById ||
        ((item.mode === "account" || item.mode === "follow") && normalizedQuery
          ? existingCollections.find(
              (c) =>
                c.type === "account" &&
                c.dataKind !== "audience" &&
                normalizeHandle(c.accountProfile?.username || c.query) ===
                  normalizedQuery,
            )
          : undefined);
      if (!matchedTarget) return false;
      pendingTargetId = matchedTarget.id;
      const entryKey = item.id || key;
      if (attemptedAutoImportIdsRef.current.has(entryKey)) return false;
      const followChanged =
        item.mode === "follow" &&
        Array.isArray(item.logs) &&
        item.logs.some((line) =>
          /\+[1-9]\d*件\s*\/\s*-\d+件|\+\d+件\s*\/\s*-[1-9]\d*件/.test(line),
        ) &&
        (!item.id || !importedIds.has(item.id));
      const followCountMismatch =
        item.mode === "follow" &&
        typeof item.count === "number" &&
        (item.relation === "followers"
          ? matchedTarget.audiences?.followers?.length !== item.count ||
            matchedTarget.accountProfile?.followersCount !== item.count
          : matchedTarget.audiences?.following?.length !== item.count ||
            matchedTarget.accountProfile?.followingCount !== item.count);
      if (followChanged || followCountMismatch) return true;
      return !isOutputAlreadyImported(item.output, item.count);
    });
    if (!pending?.output) return;
    attemptedAutoImportIdsRef.current.add(
      pending.id || normalizeOutputKey(pending.output),
    );
    void importFromOutput(pending.output, {
      mode:
        pending.mode === "search"
          ? "search"
          : pending.mode === "follow"
            ? "follow"
            : "account",
      value: pending.query || "",
      relation: pending.relation === "followers" ? "followers" : "following",
      count: pending.count,
      targetCollectionId: pendingTargetId || pending.target_collection_id,
      stayOnView: true,
    }).then((ok) => {
      if (ok && pending.id) {
        importedIds.add(pending.id);
        saveJson(
          "x-archive-twtoru-imported-ids",
          [...importedIds].slice(-100),
        );
      }
    });
  }, [
    connected,
    autoImport,
    importing,
    state.running,
    history,
    existingCollections,
    importedOutputs,
    importFromOutput,
  ]);

  useEffect(() => {
    void checkConnection();
  }, [checkConnection]);

  useEffect(() => {
    if (connected !== "online" || !value.trim()) {
      setOutputInfo({
        exists: false,
        count: 0,
        has_state: false,
        has_recheck_state: false,
      });
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const output = defaultOutputPath(mode, value, relation);
        const info = await fetchJson<{
          exists: boolean;
          count: number;
          has_state: boolean;
          has_recheck_state: boolean;
        }>(`/api/output-info?path=${encodeURIComponent(output)}`);
        setOutputInfo(info);
      } catch {
        setOutputInfo({
          exists: false,
          count: 0,
          has_state: false,
          has_recheck_state: false,
        });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [connected, mode, value, relation, state.done, fetchJson]);

  useEffect(() => {
    if (connected !== "online" || !state.running) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchJson<TwtoruState>("/api/state");
        setState(next);
        const wasCancelled = /中止|cancel/i.test(next.status || "");
        const noNewPostsLog = next.logs.some((line) =>
          /新しい投稿はありませんでした|今回は\s*0\s*件|追加:\s*0\s*件/.test(line),
        );
        if (
          !next.running &&
          next.done &&
          !wasCancelled &&
          next.last_output &&
          autoImport
        ) {
          const importKey = `${next.last_output}|${next.logs.length}`;
          if (lastAutoImportedRef.current !== importKey) {
            lastAutoImportedRef.current = importKey;
            if (noNewPostsLog) {
              setImportedResultKey(importKey);
              onToast(
                isJa
                  ? "新しく取得したデータがないため自動取り込みをスキップしました"
                  : "Skipped auto-import (no new items)",
              );
              return;
            }
            const followUpdatedLog = next.logs.some((line) =>
              /\+\d+件\s*\/\s*-\d+件/.test(line),
            );
            const info = await fetchJson<{
              exists: boolean;
              count: number;
              has_state: boolean;
              has_recheck_state: boolean;
            }>(
              `/api/output-info?path=${encodeURIComponent(next.last_output)}`,
            ).catch(() => null);
            if (
              !followUpdatedLog &&
              info?.exists &&
              isOutputAlreadyImported(next.last_output, info.count)
            ) {
              setImportedResultKey(importKey);
              onToast(
                isJa
                  ? "新しく取得したデータがないため自動取り込みをスキップしました"
                  : "Skipped auto-import (no new items)",
              );
              return;
            }
            void importFromOutput(next.last_output, {
              ...(pendingMetaRef.current || {
                mode: inferMetaFromOutputPath(next.last_output).mode,
                value: inferMetaFromOutputPath(next.last_output).value,
                relation: inferMetaFromOutputPath(next.last_output).relation,
              }),
              stayOnView: true,
            }).then((ok) => {
              if (ok) setImportedResultKey(importKey);
            });
          }
        }
      } catch {
        setConnected("offline");
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [connected, state.running, autoImport, fetchJson, importFromOutput]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [state.logs]);

  const startFetch = async (useRecheck = false) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setError(
        isJa
          ? "ユーザー名または検索語を入力してください"
          : "Enter a username or search query",
      );
      return;
    }
    if (mode !== "follow" && Boolean(startDate) !== Boolean(endDate)) {
      setError(
        isJa
          ? "期間を指定する場合は開始日と終了日の両方を選択してください"
          : "Select both start and end dates",
      );
      return;
    }
    const output = defaultOutputPath(mode, trimmed, relation);
    if (mode === "search") rememberSearchQuery(trimmed);
    else rememberUsername(trimmed);
    pendingMetaRef.current = { mode, value: trimmed, relation };
    lastAutoImportedRef.current = "";
    setImportedResultKey("");
    setError("");
    try {
      await fetchJson("/api/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          value: trimmed,
          output,
          start: mode === "follow" ? "" : startDate,
          end: mode === "follow" ? "" : endDate,
          recheck:
            mode === "account" && !startDate && !endDate ? useRecheck : false,
          relation,
          limit: Number(limit) > 0 ? Math.floor(Number(limit)) : 1000,
        }),
      });
      const next = await fetchJson<TwtoruState>("/api/state");
      setState(next);
      onToast(
        useRecheck
          ? isJa
            ? "ついとるで全期間を再確認しています"
            : "Rechecking full history via twtoru"
          : isJa
            ? "ついとるで取得を開始しました"
            : "Fetch started via twtoru",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const stopFetch = async () => {
    try {
      await fetchJson("/api/stop", { method: "POST" });
      onToast(isJa ? "中止をリクエストしました" : "Stop requested");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const addAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!newAlias.trim() || !newCookies.trim()) return;
    setError("");
    try {
      await fetchJson("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alias: newAlias.trim(),
          cookies: newCookies.trim(),
        }),
      });
      setNewAlias("");
      setNewCookies("");
      await loadAccounts();
      onToast(isJa ? "Cookieアカウントを追加しました" : "Cookie account added");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const reactivateAccount = async (alias: string) => {
    try {
      await fetchJson(`/api/accounts/${encodeURIComponent(alias)}/reactivate`, {
        method: "POST",
      });
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteAccount = async (alias: string) => {
    try {
      await fetchJson(`/api/accounts/${encodeURIComponent(alias)}`, {
        method: "DELETE",
      });
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (showIntro) {
    const proceed = () => {
      if (dontShowAgain) saveJson(introHiddenKey, true);
      setShowIntro(false);
    };
    const twtoruIconPath = `${publicBase}assets/logo/twtoru_icon.png`;
    const twviewIconPath = `${publicBase}assets/logo/twview_logo_192.png`;
    return (
      <section className="screen fetch-screen">
        <div className="fetch-card fetch-intro-card">
          <div className="fetch-intro-hero">
            <div className="fetch-intro-pair" aria-hidden="true">
              <div className="fetch-intro-app-tile">
                <img src={twtoruIconPath} alt="" />
              </div>
              <span className="fetch-intro-link-icon">
                <IconArrowsLeftRight size={20} stroke={1.8} />
              </span>
              <div className="fetch-intro-app-tile">
                <img src={twviewIconPath} alt="" />
              </div>
            </div>
            <h2>
              {isJa ? "ついとると連携して取得" : "Fetch posts with twtoru"}
            </h2>
            <p className="fetch-intro-lead">
              {isJa
                ? "同じ PC 上で動く「ついとる」を使って、投稿・検索・フォローをそのままついびゅへ取り込めます。"
                : "Use twtoru on your PC to fetch posts, search results, and follow lists right into TwView."}
            </p>
          </div>

          <div className="fetch-intro-features">
            <div className="fetch-intro-feature">
              <span className="fetch-intro-feature-icon" aria-hidden="true">
                <IconDownload size={19} stroke={1.9} />
              </span>
              <div>
                <b>
                  {isJa ? "取得から閲覧まで自動" : "Auto-import after fetch"}
                </b>
                <p>
                  {isJa
                    ? "twscrape 経由で JSONL を取得し、完了するとそのままタイムラインに追加します。"
                    : "Fetches JSONL via twscrape and adds it straight to your timeline."}
                </p>
              </div>
            </div>
            <div className="fetch-intro-feature">
              <span className="fetch-intro-feature-icon" aria-hidden="true">
                <IconShieldLock size={19} stroke={1.9} />
              </span>
              <div>
                <b>{isJa ? "Cookie はローカル完結" : "Cookies stay local"}</b>
                <p>
                  {isJa
                    ? "auth_token / ct0 は外部サーバーへ送信されず、PC 内のついとるだけで扱います。"
                    : "Your Cookies never leave your PC — everything runs on 127.0.0.1."}
                </p>
              </div>
            </div>
            <div className="fetch-intro-feature">
              <span className="fetch-intro-feature-icon" aria-hidden="true">
                <IconRefresh size={19} stroke={1.9} />
              </span>
              <div>
                <b>{isJa ? "中断・再開・再確認に対応" : "Resume & recheck"}</b>
                <p>
                  {isJa
                    ? "レート制限待機や、既存データにない過去投稿の全期間再確認もこの画面から操作できます。"
                    : "Supports rate-limit waits, resume, and full-history rechecks right here."}
                </p>
              </div>
            </div>
          </div>

          <div className="fetch-intro-setup">
            <h3>{isJa ? "かんたん3ステップ" : "Quick setup"}</h3>
            <ol className="fetch-intro-steps">
              <li>
                <span className="fetch-intro-step-num">1</span>
                <span>
                  {isJa ? (
                    <>
                      <b>twtoru.exe</b>（または <b>twtoru-setup.exe</b>）を起動
                    </>
                  ) : (
                    <>
                      Start <b>twtoru.exe</b> or <b>twtoru-setup.exe</b>
                    </>
                  )}
                </span>
              </li>
              <li>
                <span className="fetch-intro-step-num">2</span>
                <span>
                  {isJa ? (
                    <>
                      Cookie アカウント（<b>auth_token / ct0</b>）を登録
                    </>
                  ) : (
                    <>
                      Add your Cookie account (<b>auth_token / ct0</b>)
                    </>
                  )}
                </span>
              </li>
              <li>
                <span className="fetch-intro-step-num">3</span>
                <span>
                  {isJa
                    ? "条件を選んで取得開始。終わると自動で取り込まれます"
                    : "Choose options and start fetching — results import automatically"}
                </span>
              </li>
            </ol>
          </div>

          <div className="fetch-intro-footer">
            <label className="fetch-checkbox fetch-intro-check">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
              />
              <span>{isJa ? "次回は表示しない" : "Don't show this again"}</span>
            </label>
            <button
              type="button"
              className="primary-button fetch-intro-cta"
              onClick={proceed}
            >
              {isJa ? "取得画面へ進む" : "Continue to Fetch"}
            </button>
            <a
              className="secondary-button fetch-intro-download"
              href="https://github.com/ha-3-et/twtoru/releases"
              target="_blank"
              rel="noreferrer"
            >
              {isJa
                ? "ついとるをダウンロード（GitHub）"
                : "Download twtoru (GitHub)"}
            </a>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="screen fetch-screen">
      <div className="fetch-card fetch-status-card">
        <div className="fetch-status-row">
          <span className={`fetch-dot is-${connected}`} aria-hidden="true" />
          <strong>
            {connected === "online"
              ? isJa
                ? "ついとるに接続済み"
                : "Connected to twtoru"
              : connected === "checking"
                ? isJa
                  ? "接続確認中…"
                  : "Checking connection…"
                : isJa
                  ? "ついとるに接続できません"
                  : "Cannot connect to twtoru"}
          </strong>
          <button
            type="button"
            className="secondary-button fetch-check-btn"
            onClick={() => void checkConnection()}
          >
            {isJa ? "再確認" : "Retry"}
          </button>
          <button
            type="button"
            className="secondary-button fetch-check-btn"
            onClick={() => {
              setDontShowAgain(load<boolean>(introHiddenKey, false) === true);
              setShowIntro(true);
            }}
          >
            {isJa ? "ガイド" : "Guide"}
          </button>
        </div>
        {connected === "offline" && (
          <p className="fetch-hint">
            {isJa ? (
              <>ついとるを起動してから「再確認」を押してください。</>
            ) : (
              <>
                Start twtoru and press Retry (
                <a
                  className="fetch-inline-link"
                  href="https://github.com/ha-3-et/twtoru/releases"
                  target="_blank"
                  rel="noreferrer"
                >
                  Download
                </a>
                )
              </>
            )}
          </p>
        )}
      </div>

      <div className="fetch-card">
        <div className="fetch-mode-tabs" role="tablist">
          <button
            type="button"
            className={mode === "account" ? "active" : ""}
            onClick={() => setMode("account")}
          >
            {isJa ? "アカウント投稿" : "Account"}
          </button>
          <button
            type="button"
            className={mode === "search" ? "active" : ""}
            onClick={() => setMode("search")}
          >
            {isJa ? "検索結果" : "Search"}
          </button>
          <button
            type="button"
            className={mode === "follow" ? "active" : ""}
            onClick={() => setMode("follow")}
          >
            {isJa ? "フォロー" : "Follow"}
          </button>
        </div>

        <label className="fetch-field">
          <span>
            {mode === "search"
              ? isJa
                ? "検索キーワード"
                : "Search query"
              : isJa
                ? "ユーザー名（@なし可）"
                : "Username"}
          </span>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={
              mode === "search"
                ? isJa
                  ? "例: 猫 lang:ja"
                  : "e.g. cat lang:en"
                : isJa
                  ? "例: example"
                  : "e.g. jack"
            }
            disabled={state.running}
          />
        </label>
        {mode === "search" && searchHistory.length > 0 && (
          <div className="fetch-input-history" aria-label={isJa ? "検索履歴" : "Search history"}>
            {searchHistory.map((item) => (
              <span className="fetch-history-chip" key={item}>
                <button
                  type="button"
                  className="fetch-history-chip-label"
                  disabled={state.running}
                  onClick={() => setValue(item)}
                >
                  {item}
                </button>
                <button
                  type="button"
                  className="fetch-history-chip-remove"
                  aria-label={isJa ? `${item}を履歴から削除` : `Remove ${item}`}
                  onClick={() => removeSearchHistory(item)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        {mode !== "search" && usernameHistory.length > 0 && (
          <div className="fetch-input-history" aria-label={isJa ? "入力履歴" : "Input history"}>
            {usernameHistory.map((item) => (
              <span className="fetch-history-chip" key={item}>
                <button
                  type="button"
                  className="fetch-history-chip-label"
                  disabled={state.running}
                  onClick={() => setValue(item)}
                >
                  @{item}
                </button>
                <button
                  type="button"
                  className="fetch-history-chip-remove"
                  aria-label={isJa ? `${item}を履歴から削除` : `Remove ${item}`}
                  onClick={() => removeUsernameHistory(item)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {mode === "follow" && (
          <label className="fetch-field">
            <span>{isJa ? "取得対象" : "Target"}</span>
            <select
              value={relation}
              onChange={(e) => setRelation(e.target.value as RelationType)}
              disabled={state.running}
            >
              <option value="following">
                {isJa ? "フォロー中" : "Following"}
              </option>
              <option value="followers">
                {isJa ? "フォロワー" : "Followers"}
              </option>
            </select>
          </label>
        )}

        <div className="fetch-grid">
          <label className="fetch-field">
            <span>{isJa ? "取得上限（件数）" : "Limit"}</span>
            <input
              type="number"
              min="1"
              inputMode="numeric"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              disabled={state.running}
            />
          </label>
          {mode !== "follow" && (
            <>
              <label className="fetch-field">
                <span>{isJa ? "開始日（任意）" : "Start date"}</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  disabled={state.running}
                />
              </label>
              <label className="fetch-field">
                <span>{isJa ? "終了日（任意）" : "End date"}</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  disabled={state.running}
                />
              </label>
            </>
          )}
        </div>

        {existingCollections.length > 0 && (
          <label className="fetch-field">
            <span>{isJa ? "取り込み先コレクション" : "Target collection"}</span>
            <select
              value={targetCollectionId}
              onChange={(e) => setTargetCollectionId(e.target.value)}
              disabled={importing}
            >
              <option value="">
                {isJa ? "新規作成" : "Create new collection"}
              </option>
              {existingCollections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collectionDisplayTitle(collection)}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="fetch-checkbox">
          <input
            type="checkbox"
            checked={autoImport}
            onChange={(e) => setAutoImport(e.target.checked)}
          />
          <span>
            {isJa
              ? "取得完了後に自動でついびゅへ取り込む"
              : "Automatically import after completion"}
          </span>
        </label>

        {connected === "online" &&
          value.trim() &&
          (outputInfo.exists ||
            outputInfo.has_state ||
            outputInfo.has_recheck_state) && (
            <p className="fetch-hint">
              {[
                outputInfo.exists
                  ? isJa
                    ? `保存済み: ${outputInfo.count.toLocaleString()} 件`
                    : `Saved: ${outputInfo.count.toLocaleString()}`
                  : "",
                outputInfo.has_state || outputInfo.has_recheck_state
                  ? isJa
                    ? "続きから再開できます"
                    : "Resumable"
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}

        {error && <p className="fetch-error">{error}</p>}

        <div className="fetch-actions">
          <button
            type="button"
            className="primary-button fetch-post"
            disabled={connected !== "online" || state.running || importing}
            onClick={() => void startFetch(false)}
          >
            {mode === "search"
              ? isJa
                ? "検索結果を取得"
                : "Fetch search results"
              : mode === "follow"
                ? relation === "following"
                  ? isJa
                    ? "フォロー中を取得"
                    : "Fetch following"
                  : isJa
                    ? "フォロワーを取得"
                    : "Fetch followers"
                : isJa
                  ? "投稿を取得 / 続きから取得"
                  : "Start / Resume fetch"}
          </button>
          {mode === "account" && (
            <button
              type="button"
              className="secondary-button"
              disabled={
                connected !== "online" ||
                state.running ||
                importing ||
                Boolean(startDate || endDate) ||
                !(outputInfo.exists && outputInfo.count > 0)
              }
              title={
                startDate || endDate
                  ? isJa
                    ? "期間をクリアすると全期間を再確認できます"
                    : "Clear date range to recheck full history"
                  : !(outputInfo.exists && outputInfo.count > 0)
                    ? isJa
                      ? "先に投稿を取得してから再確認できます"
                      : "Fetch posts first before rechecking"
                    : ""
              }
              onClick={() => void startFetch(true)}
            >
              {startDate || endDate
                ? isJa
                  ? "期間指定中は対象外"
                  : "Unavailable with dates"
                : isJa
                  ? "全期間を再確認"
                  : "Recheck full history"}
            </button>
          )}
          {state.running && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => void stopFetch()}
            >
              {isJa ? "取得を中止" : "Stop"}
            </button>
          )}
          {!state.running &&
            state.last_output &&
            (() => {
              const currentResultKey = `${state.last_output}|${state.logs.length}`;
              const matchesCurrentOutput =
                outputInfo.exists &&
                normalizeOutputKey(defaultOutputPath(mode, value, relation)) ===
                  normalizeOutputKey(state.last_output);
              const alreadyImported =
                importedResultKey === currentResultKey ||
                isOutputAlreadyImported(
                  state.last_output,
                  matchesCurrentOutput ? outputInfo.count : undefined,
                );
              return (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={
                    connected !== "online" || importing || alreadyImported
                  }
                  onClick={() => {
                    void importFromOutput(
                      state.last_output,
                      pendingMetaRef.current || undefined,
                    ).then((ok) => {
                      if (ok) setImportedResultKey(currentResultKey);
                    });
                  }}
                >
                  {importing
                    ? isJa
                      ? "取り込み中…"
                      : "Importing…"
                    : alreadyImported
                      ? isJa
                        ? "取り込み済み"
                        : "Imported"
                      : isJa
                        ? "結果を取り込む"
                        : "Import result"}
                </button>
              );
            })()}
        </div>
      </div>

      <div className="fetch-card">
        <div className="fetch-log-header">
          <strong>
            {isJa ? "ステータス" : "Status"}: {state.status}
          </strong>
          {state.running && (
            <span
              className="loading-spinner fetch-spinner"
              aria-hidden="true"
            />
          )}
        </div>
        {state.last_output && (
          <small className="fetch-output-path">{state.last_output}</small>
        )}
        <pre ref={logRef} className="fetch-logs">
          {state.logs.length
            ? state.logs
                .map((line) => {
                  if (!isJa) return line;
                  const nextMatch =
                    /next\s+available\s+at\s+(\d{1,2}:\d{2}(?::\d{2})?)/i.exec(
                      line,
                    );
                  if (nextMatch) {
                    return `レート制限のため待機中（再開予定: ${nextMatch[1]}）`;
                  }
                  const lower = line.toLowerCase();
                  if (
                    lower.includes("no account available") ||
                    lower.includes("no active account") ||
                    lower.includes("empty pool")
                  ) {
                    return "有効な Cookie アカウントがないか、レート制限のため待機中です。";
                  }
                  if (
                    /\b326\b/.test(lower) ||
                    lower.includes("authorization: denied") ||
                    lower.includes("account is temporarily") ||
                    lower.includes("locked")
                  ) {
                    return "X アカウントがアクセス制限またはロックされています。ブラウザーで x.com にログインして確認してください。";
                  }
                  if (
                    /\b(401|403)\b/.test(lower) ||
                    lower.includes("could not authenticate") ||
                    lower.includes("invalid or expired token") ||
                    lower.includes("bad authentication")
                  ) {
                    return "認証に失敗しました。Cookie（auth_token / ct0）が期限切れか無効な可能性があります。";
                  }
                  if (
                    /\b429\b/.test(lower) ||
                    lower.includes("rate limit") ||
                    lower.includes("too many requests")
                  ) {
                    return "X のレート制限に達しました。しばらく待機してから自動で再開します。";
                  }
                  if (
                    /\b404\b/.test(lower) ||
                    lower.includes("not found") ||
                    lower.includes("does not exist")
                  ) {
                    return "指定されたユーザーまたは対象が見つかりませんでした。";
                  }
                  if (
                    lower.includes("timeout") ||
                    lower.includes("timed out") ||
                    lower.includes("connecterror") ||
                    lower.includes("connection error")
                  ) {
                    return "通信エラーが発生しました。インターネット接続や X へのアクセス状況を確認してください。";
                  }
                  if (lower.includes("permission denied")) {
                    return "保存先ファイルに書き込めませんでした。別アプリで開かれていないか確認してください。";
                  }
                  return line;
                })
                .join("\n")
            : isJa
              ? "ログはまだありません。"
              : "No logs yet."}
        </pre>
      </div>

      {connected === "online" && (
        <div className="fetch-card">
          <button
            type="button"
            className="fetch-accounts-toggle"
            onClick={() => {
              setAccountsOpen((v) => !v);
              if (!accountsOpen) void loadAccounts();
            }}
          >
            <strong>
              {isJa
                ? `Cookieアカウント（${accounts.length}件）`
                : `Cookie accounts (${accounts.length})`}
            </strong>
            <span>{accountsOpen ? "▲" : "▼"}</span>
          </button>
          {accountsOpen && (
            <div className="fetch-accounts-body">
              {accounts.length > 0 && (
                <div className="fetch-account-list">
                  {accounts.map((acc) => (
                    <div className="fetch-account-row" key={acc.username}>
                      <span>
                        <b>{acc.username}</b>{" "}
                        <small
                          className={
                            acc.active === false ? "is-error" : "is-ok"
                          }
                        >
                          {acc.active === false
                            ? isJa
                              ? "要確認"
                              : "Inactive"
                            : isJa
                              ? "有効"
                              : "Active"}
                        </small>
                      </span>
                      <div className="fetch-account-actions">
                        {acc.active === false && (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => void reactivateAccount(acc.username)}
                          >
                            {isJa ? "再有効化" : "Reactivate"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void deleteAccount(acc.username)}
                        >
                          {isJa ? "削除" : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <form
                className="fetch-account-form"
                onSubmit={(e) => void addAccount(e)}
              >
                <input
                  value={newAlias}
                  onChange={(e) => setNewAlias(e.target.value)}
                  placeholder={
                    isJa ? "登録名（例: main）" : "Alias (e.g. main)"
                  }
                />
                <input
                  value={newCookies}
                  onChange={(e) => setNewCookies(e.target.value)}
                  placeholder="auth_token=...; ct0=..."
                />
                <button
                  type="submit"
                  className="primary-button"
                  disabled={!newAlias.trim() || !newCookies.trim()}
                >
                  {isJa ? "追加" : "Add"}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
      {connected === "online" && (
        <div className="fetch-card">
          <button
            type="button"
            className="fetch-accounts-toggle"
            onClick={() => {
              const next = !historyOpen;
              setHistoryOpen(next);
              if (next) void loadHistory();
            }}
          >
            <strong>
              {isJa
                ? `取得履歴（${history.length}件）`
                : `Fetch history (${history.length})`}
            </strong>
            <span>{historyOpen ? "▲" : "▼"}</span>
          </button>
          {historyOpen && (
            <div className="fetch-history-body">
              {history.length === 0 ? (
                <p className="fetch-hint">
                  {isJa
                    ? "取得履歴はまだありません。"
                    : "No fetch history yet."}
                </p>
              ) : (
                <>
                  <div className="fetch-history-list">
                    {history.map((item, index) => {
                      const modeLabel =
                        item.mode === "search"
                          ? isJa
                            ? "検索"
                            : "Search"
                          : item.mode === "follow"
                            ? item.relation === "followers"
                              ? isJa
                                ? "フォロワー"
                                : "Followers"
                              : isJa
                                ? "フォロー"
                                : "Following"
                            : isJa
                              ? "アカウント"
                              : "Account";
                      const statusLabel =
                        item.status === "done"
                          ? isJa
                            ? "完了"
                            : "Done"
                          : item.status === "cancelled"
                            ? isJa
                              ? "中止"
                              : "Cancelled"
                            : item.status === "error"
                              ? isJa
                                ? "エラー"
                                : "Error"
                              : item.status || (isJa ? "不明" : "Unknown");
                      const statusCls =
                        item.status === "done"
                          ? "is-ok"
                          : item.status === "error"
                            ? "is-error"
                            : "is-warn";
                      const details = [
                        typeof item.count === "number"
                          ? isJa
                            ? `保存件数: ${item.count.toLocaleString()} 件`
                            : `Saved: ${item.count.toLocaleString()}`
                          : "",
                        item.limit && item.limit > 0
                          ? isJa
                            ? `上限: ${item.limit.toLocaleString()} 件`
                            : `Limit: ${item.limit.toLocaleString()}`
                          : "",
                        item.recheck ? (isJa ? "全期間再確認" : "Recheck") : "",
                        item.start && item.end
                          ? isJa
                            ? `期間: ${item.start} 〜 ${item.end}`
                            : `${item.start} – ${item.end}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <div
                          className="fetch-history-item"
                          key={item.id || `${item.timestamp}-${index}`}
                        >
                          <div className="fetch-history-top">
                            <span className="fetch-history-meta">
                              <span className="fetch-history-badge">
                                {modeLabel}
                              </span>
                              <small
                                className={`fetch-history-status ${statusCls}`}
                              >
                                {statusLabel}
                              </small>
                              <b>
                                {item.query || (isJa ? "(未指定)" : "(empty)")}
                              </b>
                            </span>
                            {item.timestamp && (
                              <small className="fetch-history-time">
                                {item.timestamp}
                              </small>
                            )}
                          </div>
                          {details && (
                            <small className="fetch-history-detail">
                              {details}
                            </small>
                          )}
                          {item.status === "error" && item.message && (
                            <small className="fetch-history-error">
                              {item.message}
                            </small>
                          )}
                          <div className="fetch-account-actions">
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                const nextMode: FetchMode =
                                  item.mode === "search"
                                    ? "search"
                                    : item.mode === "follow"
                                      ? "follow"
                                      : "account";
                                setMode(nextMode);
                                setValue(item.query || "");
                                setRelation(
                                  item.relation === "followers"
                                    ? "followers"
                                    : "following",
                                );
                                setLimit(
                                  item.limit && item.limit > 0
                                    ? String(item.limit)
                                    : "1000",
                                );
                                setStartDate(item.start || "");
                                setEndDate(item.end || "");
                                setError("");
                                onToast(
                                  isJa
                                    ? "取得条件を復元しました"
                                    : "Conditions restored",
                                );
                                scrollPageTop();
                              }}
                            >
                              {isJa ? "条件を復元" : "Restore"}
                            </button>
                            {item.output &&
                              (() => {
                                const itemImported = isOutputAlreadyImported(
                                  item.output,
                                  item.count,
                                );
                                return (
                                  <button
                                    type="button"
                                    className="secondary-button"
                                    disabled={importing || itemImported}
                                    onClick={() =>
                                      void importFromOutput(item.output!, {
                                        mode:
                                          item.mode === "search"
                                            ? "search"
                                            : item.mode === "follow"
                                              ? "follow"
                                              : "account",
                                        value: item.query || "",
                                        relation:
                                          item.relation === "followers"
                                            ? "followers"
                                            : "following",
                                        count: item.count,
                                        targetCollectionId:
                                          item.target_collection_id || undefined,
                                      })
                                    }
                                  >
                                    {itemImported
                                      ? isJa
                                        ? "取り込み済み"
                                        : "Imported"
                                      : isJa
                                        ? "取り込む"
                                        : "Import"}
                                  </button>
                                );
                              })()}
                            {item.id && Array.isArray(item.logs) && item.logs.length > 0 && (
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() =>
                                  setExpandedHistoryLogId((prev) =>
                                    prev === item.id ? null : item.id!,
                                  )
                                }
                              >
                                {expandedHistoryLogId === item.id
                                  ? isJa
                                    ? "ログを閉じる"
                                    : "Hide log"
                                  : isJa
                                    ? "ログを表示"
                                    : "View log"}
                              </button>
                            )}
                            {item.id && (
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() => void deleteHistoryItem(item.id)}
                              >
                                {isJa ? "削除" : "Delete"}
                              </button>
                            )}
                          </div>
                          {item.id &&
                            expandedHistoryLogId === item.id &&
                            Array.isArray(item.logs) &&
                            item.logs.length > 0 && (
                              <pre className="fetch-logs">
                                {item.logs.join("\n")}
                              </pre>
                            )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="fetch-history-clear-row">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void clearHistoryAll()}
                    >
                      {isJa ? "履歴をすべて削除" : "Clear all history"}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {connected === "online" && (
        <div className="fetch-card">
          <button
            type="button"
            className="fetch-accounts-toggle"
            onClick={() => {
              const next = !schedulesOpen;
              setSchedulesOpen(next);
              if (next) void loadSchedules();
            }}
          >
            <strong>
              {isJa
                ? `定期実行（${schedules.length}件）`
                : `Schedules (${schedules.length})`}
            </strong>
            <span>{schedulesOpen ? "▲" : "▼"}</span>
          </button>
          {schedulesOpen && (
            <div className="fetch-history-body">
              <div className="fetch-schedule-add">
                <select
                  value={scheduleType}
                  onChange={(e) =>
                    setScheduleType(
                      e.target.value === "daily" ? "daily" : "interval",
                    )
                  }
                  aria-label={isJa ? "スケジュール種別" : "Schedule type"}
                >
                  <option value="interval">
                    {isJa ? "間隔で指定" : "Interval"}
                  </option>
                  <option value="daily">
                    {isJa ? "時刻＋間隔で指定" : "Time + interval"}
                  </option>
                </select>
                {scheduleType === "interval" ? (
                  <span className="fetch-schedule-group">
                    <input
                      type="number"
                      min="1"
                      inputMode="numeric"
                      value={scheduleIntervalValue}
                      onChange={(e) => setScheduleIntervalValue(e.target.value)}
                      aria-label={isJa ? "間隔の値" : "Interval value"}
                    />
                    <select
                      value={scheduleIntervalUnit}
                      onChange={(e) =>
                        setScheduleIntervalUnit(
                          e.target.value === "minutes" ? "minutes" : "hours",
                        )
                      }
                      aria-label={isJa ? "間隔の単位" : "Interval unit"}
                    >
                      <option value="minutes">
                        {isJa ? "分ごと" : "min"}
                      </option>
                      <option value="hours">
                        {isJa ? "時間ごと" : "hours"}
                      </option>
                    </select>
                  </span>
                ) : (
                  <span className="fetch-schedule-group">
                    <input
                      type="time"
                      value={scheduleRunTime}
                      onChange={(e) => setScheduleRunTime(e.target.value)}
                      aria-label={isJa ? "実行時刻" : "Run time"}
                    />
                    <input
                      type="number"
                      min="1"
                      max="365"
                      inputMode="numeric"
                      value={scheduleIntervalDays}
                      onChange={(e) => setScheduleIntervalDays(e.target.value)}
                      aria-label={isJa ? "実行間隔（日）" : "Days"}
                    />
                    <small>{isJa ? "日ごと" : "days"}</small>
                  </span>
                )}
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void addScheduleFromForm()}
                >
                  {isJa ? "現在の条件を登録" : "Add current"}
                </button>
              </div>
              <label className="fetch-checkbox">
                <input
                  type="checkbox"
                  checked={backgroundEnabled}
                  onChange={(e) =>
                    void toggleBackgroundEnabled(e.target.checked)
                  }
                />
                <span>
                  {isJa
                    ? "バックグラウンド実行を有効にする（ウィンドウを閉じても裏で継続）"
                    : "Keep running in background when closed"}
                </span>
              </label>
              {schedules.length === 0 ? (
                <p className="fetch-hint">
                  {isJa
                    ? "定期実行の登録はまだありません。"
                    : "No schedules yet."}
                </p>
              ) : (
                <div className="fetch-history-list">
                  {schedules.map((item) => {
                    const intervalLabel =
                      item.schedule_type === "daily"
                        ? isJa
                          ? `${Number(item.interval_days || 1) === 1 ? "毎日" : `${item.interval_days}日ごと`} ${item.run_time || "09:00"}`
                          : `Every ${Number(item.interval_days || 1) === 1 ? "day" : `${item.interval_days}d`} at ${item.run_time || "09:00"}`
                        : item.interval_minutes >= 60 &&
                            item.interval_minutes % 60 === 0
                          ? isJa
                            ? `${item.interval_minutes / 60}時間ごと`
                            : `Every ${item.interval_minutes / 60}h`
                          : isJa
                            ? `${item.interval_minutes}分ごと`
                            : `Every ${item.interval_minutes}m`;
                    const modeLabel =
                      item.mode === "search"
                        ? isJa
                          ? "検索"
                          : "Search"
                        : item.mode === "follow"
                          ? item.relation === "followers"
                            ? isJa
                              ? "フォロワー"
                              : "Followers"
                            : isJa
                              ? "フォロー"
                              : "Following"
                          : isJa
                            ? "アカウント"
                            : "Account";
                    const details = [
                      intervalLabel,
                      item.limit
                        ? isJa
                          ? `上限: ${item.limit.toLocaleString()} 件`
                          : `Limit: ${item.limit.toLocaleString()}`
                        : "",
                      item.enabled && item.next_run_at
                        ? isJa
                          ? `次回: ${item.next_run_at}`
                          : `Next: ${item.next_run_at}`
                        : "",
                      item.last_run_at
                        ? (() => {
                            const resultLabel =
                              item.last_status === "done"
                                ? isJa
                                  ? "成功"
                                  : "OK"
                                : item.last_status === "cancelled"
                                  ? isJa
                                    ? "中止"
                                    : "Cancelled"
                                  : item.last_status === "error"
                                    ? isJa
                                      ? "失敗"
                                      : "Failed"
                                    : "";
                            return isJa
                              ? `前回: ${item.last_run_at}${resultLabel ? `（${resultLabel}）` : ""}`
                              : `Last: ${item.last_run_at}${resultLabel ? ` (${resultLabel})` : ""}`;
                          })()
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <div className="fetch-history-item" key={item.id}>
                        <div className="fetch-history-top">
                          <span className="fetch-history-meta">
                            <span className="fetch-history-badge">
                              {modeLabel}
                            </span>
                            <small
                              className={`fetch-history-status ${item.enabled ? "is-ok" : "is-warn"}`}
                            >
                              {item.enabled
                                ? isJa
                                  ? "有効"
                                  : "Active"
                                : isJa
                                  ? "停止中"
                                  : "Paused"}
                            </small>
                            <b>{item.value}</b>
                          </span>
                        </div>
                        <small className="fetch-history-detail">{details}</small>
                        {item.last_status === "error" && item.last_message && (
                          <small className="fetch-history-error">
                            {item.last_message}
                          </small>
                        )}
                        <div className="fetch-account-actions">
                          {Array.isArray(item.last_logs) &&
                            item.last_logs.length > 0 && (
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() =>
                                  setExpandedScheduleLogId((prev) =>
                                    prev === item.id ? null : item.id,
                                  )
                                }
                              >
                                {expandedScheduleLogId === item.id
                                  ? isJa
                                    ? "ログを閉じる"
                                    : "Hide log"
                                  : isJa
                                    ? "前回のログ"
                                    : "Last log"}
                              </button>
                            )}
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => void toggleSchedule(item)}
                          >
                            {item.enabled
                              ? isJa
                                ? "停止"
                                : "Pause"
                              : isJa
                                ? "再開"
                                : "Resume"}
                          </button>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => void deleteSchedule(item.id)}
                          >
                            {isJa ? "削除" : "Delete"}
                          </button>
                        </div>
                        {expandedScheduleLogId === item.id &&
                          Array.isArray(item.last_logs) &&
                          item.last_logs.length > 0 && (
                            <pre className="fetch-logs">
                              {item.last_logs.join("\n")}
                            </pre>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ImportViewLegacy({
  copy,
  existingCollections,
  onImport,
  onBack,
  onMenu,
}: {
  copy: Copy;
  existingCollections: Collection[];
  onImport: (
    files: File[],
    choice?: CollectionType,
    title?: string,
    targetCollectionId?: string,
    audienceType?: AudienceType,
    audienceOwner?: string,
    options?: { stayOnView?: boolean },
  ) => Promise<void>;
  onBack?: () => void;
  onMenu?: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [previewCollections, setPreviewCollections] = useState<Collection[]>(
    [],
  );
  const [kind, setKind] = useState<CollectionType>("account");
  const [title, setTitle] = useState("");
  const [audienceType, setAudienceType] = useState<AudienceType | "">("");
  const [audienceOwner, setAudienceOwner] = useState("");
  const [targetCollectionId, setTargetCollectionId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const isAudience = previewCollections.some(
    (collection) => collection.dataKind === "audience",
  );
  const matchingCollections = previewCollections.length
    ? existingCollections.filter((collection) =>
        isAudience
          ? collection.dataKind === "audience" &&
            audienceType !== "" &&
            audienceOwner.trim() !== "" &&
            importMergeError([
              { ...previewCollections[0], audienceType, audienceOwner },
              collection,
            ]) === null
          : collection.dataKind !== "audience" &&
            collection.type === kind &&
            importMergeError([...previewCollections, collection]) === null,
      )
    : [];
  const pick = (fileList?: FileList | null) => {
    const selectedFiles = fileList ? [...fileList] : [];
    if (!selectedFiles.length) return;
    setFiles(selectedFiles);
    setPreviewCollections([]);
    setTargetCollectionId("");
    setAudienceType("");
    setAudienceOwner("");
    setError("");
    // ファイル内容を先に解析し、共通ハッシュタグを含む検索データは
    // キーワードとして扱う。解析に失敗した場合は従来どおりアカウントを初期値にする。
    void Promise.all(selectedFiles.map(importFile))
      .then((results) => {
        const importedCollections = results.map((result) => result.collection);
        const hasAudience = importedCollections.some(
          (collection) => collection.dataKind === "audience",
        );
        if (
          hasAudience &&
          importedCollections.some(
            (collection) => collection.dataKind !== "audience",
          )
        ) {
          setError(copy.import.mixedTypesError);
          return;
        }
        if (hasAudience) {
          const audienceTypes = [
            ...new Set(
              importedCollections
                .map((collection) => collection.audienceType)
                .filter((value): value is AudienceType => !!value),
            ),
          ];
          const owners = [
            ...new Set(
              importedCollections
                .map((collection) =>
                  collection.audienceOwner
                    ?.replace(/^@/, "")
                    .toLocaleLowerCase(),
                )
                .filter((value): value is string => !!value),
            ),
          ];
          if (audienceTypes.length > 1) {
            setError(copy.import.audienceTypeMismatch);
            return;
          }
          if (owners.length > 1) {
            setError(copy.import.audienceOwnerMismatch);
            return;
          }
          setPreviewCollections(importedCollections);
          setKind("account");
          setAudienceType(audienceTypes[0] || "");
          setAudienceOwner(
            importedCollections.find((collection) => collection.audienceOwner)
              ?.audienceOwner || "",
          );
          const matches = existingCollections.filter(
            (collection) =>
              collection.dataKind === "audience" &&
              audienceTypes[0] &&
              owners[0] &&
              collection.audienceType === audienceTypes[0] &&
              collection.audienceOwner
                ?.replace(/^@/, "")
                .toLocaleLowerCase() === owners[0],
          );
          if (matches.length === 1) setTargetCollectionId(matches[0].id);
          return;
        }
        const mergeError = importMergeError(importedCollections);
        if (mergeError) {
          setError(copy.import[mergeError]);
          return;
        }
        const nextKind =
          results[0].collection.type === "account" ? "account" : "keyword";
        const matches = existingCollections.filter(
          (collection) =>
            collection.dataKind !== "audience" &&
            collection.type === nextKind &&
            importMergeError([...importedCollections, collection]) === null,
        );
        setPreviewCollections(importedCollections);
        setKind(nextKind);
        if (matches.length === 1) setTargetCollectionId(matches[0].id);
      })
      .catch(() => setKind("account"));
  };
  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>(
      '.drop-zone input[type="file"]',
    );
    if (input)
      input.accept =
        ".csv,.xml,.json,.jsonl,.xlsx,.xls,text/csv,text/xml,application/json,application/x-ndjson,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel";
    const formats = document.querySelector<HTMLElement>(
      ".drop-zone > span:last-child",
    );
    if (formats && !files.length)
      formats.textContent = "CSV / XML / JSON / XLSX（複数選択可）";
  }, [files]);
  useEffect(() => {
    const select = document.querySelector<HTMLSelectElement>(
      ".import-options select",
    );
    select?.querySelector('option[value="hashtag"]')?.remove();
  }, [files, kind]);
  const submit = async () => {
    if (!files.length) return;
    if (isAudience && (!audienceType || !audienceOwner.trim())) {
      setError(copy.import.audienceRequired);
      return;
    }
    setLoading(true);
    try {
      await onImport(
        files,
        kind === "hashtag" ? "keyword" : kind,
        title,
        matchingCollections.some(
          (collection) => collection.id === targetCollectionId,
        )
          ? targetCollectionId
          : undefined,
        audienceType || undefined,
        audienceOwner,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.import.failure);
    } finally {
      setLoading(false);
    }
  };
  const leftAction = onBack || onMenu;
  return (
    <section className="import-screen" aria-busy={loading}>
      {loading && (
        <div className="import-loading-layer" role="status" aria-live="polite">
          <span className="loading-spinner" aria-hidden="true" />
          <b>{copy.import.loading}</b>
        </div>
      )}
      <header className="header">
        <button
          className="icon-button"
          onClick={leftAction}
          disabled={!leftAction}
          aria-label={onBack ? copy.detail.back : copy.menu}
        >
          {onBack ? <ChevronLeft /> : <Menu />}
        </button>
        <strong className="header-title">{copy.titles.import}</strong>
        <span />
      </header>
      <div className="import-content">
        <div className="import-intro">
          <div className="import-icon">
            <FileUp />
          </div>
          <h1>{copy.import.title}</h1>
          <p>{copy.import.body}</p>
        </div>
        <label className="drop-zone">
          <input
            type="file"
            accept=".csv,.xml,.json,.jsonl,.xlsx,.xls,text/csv,text/xml,application/json,application/x-ndjson,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            multiple
            onChange={(e) => pick(e.target.files)}
          />
          {files.length > 0 ? (
            <>
              <b>{files.map((selected) => selected.name).join(", ")}</b>
              <span>
                {(
                  files.reduce((total, selected) => total + selected.size, 0) /
                  1024
                ).toFixed(1)}{" "}
                KB · {copy.import.changeFile}
              </span>
            </>
          ) : (
            <>
              <strong>＋</strong>
              <b>{copy.import.chooseFile}</b>
              <span>CSV / XML / JSON / XLSX（複数選択可）</span>
            </>
          )}
        </label>
        <div
          className="download-tools"
          aria-label={copy.import.downloadToolsTitle}
        >
          <span>{copy.import.downloadToolsTitle}</span>
          <div>
            <a href="/downloads/fetch_x_api.py" download>
              {copy.import.downloadPython}
            </a>
          </div>
        </div>
        {files.length > 0 && (
          <div className="import-options">
            <label>
              {copy.import.kind}
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as CollectionType)}
              >
                <option value="account">{copy.labels.account}</option>
                <option value="keyword">{copy.labels.keyword}</option>
                <option value="hashtag">{copy.labels.hashtag}</option>
              </select>
            </label>
            <label>
              {copy.import.titleLabel}
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={copy.import.titlePlaceholder}
              />
            </label>
            {matchingCollections.length > 0 && (
              <label>
                {copy.import.mergeTarget}
                <select
                  value={targetCollectionId}
                  onChange={(e) => setTargetCollectionId(e.target.value)}
                >
                  <option value="">{copy.import.createNewCollection}</option>
                  {matchingCollections.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <button
          className="primary-button"
          disabled={!files.length || loading || !!error}
          onClick={submit}
        >
          {loading ? copy.import.loading : copy.import.submit}
        </button>
        <p className="privacy">{copy.import.privacy}</p>
        <details className="import-sources">
          <summary>{copy.import.sourcesTitle}</summary>
          <p>{copy.import.sourcesLead}</p>
          <ul className="import-source-list">
            <li>
              <a
                href="https://developer.x.com/en/docs/x-api"
                target="_blank"
                rel="noreferrer"
              >
                {copy.import.sourceOfficialTitle}
              </a>
              <em>{copy.import.sourceOfficialBody}</em>
            </li>
            <li>
              <a
                href="https://github.com/ha-3-et/xporter-extension"
                target="_blank"
                rel="noreferrer"
              >
                {copy.import.sourceXporterTitle}
              </a>
              <em>{copy.import.sourceXporterBody}</em>
            </li>
            <li>
              <b>{copy.import.sourceManualTitle}</b>
              <em>{copy.import.sourceManualBody}</em>
            </li>
          </ul>
        </details>
      </div>
    </section>
  );
}

function ImportView({
  copy,
  existingCollections,
  onImport,
  onBack,
  onMenu,
}: {
  copy: Copy;
  existingCollections: Collection[];
  onImport: (
    files: File[],
    choice?: CollectionType,
    title?: string,
    targetCollectionId?: string,
    audienceType?: AudienceType,
    audienceOwner?: string,
    options?: { stayOnView?: boolean },
  ) => Promise<void>;
  onBack?: () => void;
  onMenu?: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<Collection[]>([]);
  const [kind, setKind] = useState<CollectionType>("account");
  const [title, setTitle] = useState("");
  const [audienceType, setAudienceType] = useState<AudienceType | "">("");
  const [audienceOwner, setAudienceOwner] = useState("");
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const select = document.querySelector<HTMLSelectElement>(
      ".import-options select",
    );
    select?.querySelector('option[value="hashtag"]')?.remove();
  }, [files, kind]);
  const isAudience = preview.some(
    (collection) => collection.dataKind === "audience",
  );
  const audienceTypes = new Set(
    preview
      .map((collection) => collection.audienceType)
      .filter((value): value is AudienceType => !!value),
  );
  useEffect(() => {
    const select = document.querySelector<HTMLSelectElement>(
      ".import-options select",
    );
    if (select && isAudience && audienceTypes.size > 1) {
      select.disabled = true;
      const placeholder =
        select.querySelector<HTMLOptionElement>('option[value=""]');
      if (placeholder)
        placeholder.textContent = copy.import.audienceMultipleTypes;
    }
  }, [copy.import.audienceMultipleTypes, isAudience, audienceTypes.size]);
  const matches = preview.length
    ? existingCollections.filter((collection) =>
        isAudience
          ? !!audienceOwner.trim() &&
            (collection.dataKind === "audience"
              ? audienceTypes.size === 1 &&
                importMergeError([
                  ...preview.map((item) => ({
                    ...item,
                    audienceType:
                      item.audienceType || audienceType || undefined,
                    audienceOwner: item.audienceOwner || audienceOwner,
                  })),
                  collection,
                ]) === null
              : collection.type === "account" &&
                collectionAccountHandles(collection).includes(
                  audienceOwner.trim().replace(/^@/, "").toLowerCase(),
                ))
          : collection.dataKind !== "audience" &&
            collection.type === kind &&
            importMergeError([...preview, collection]) === null,
      )
    : [];
  const pick = (list: FileList | null) => {
    const selected = list ? [...list] : [];
    if (!selected.length) return;
    setFiles(selected);
    setPreview([]);
    setTargetId("");
    setAudienceType("");
    setAudienceOwner("");
    setError("");
    void Promise.all(selected.map(importFile))
      .then((results) => {
        const rows = results.map((result) => result.collection);
        const audience = rows.some(
          (collection) => collection.dataKind === "audience",
        );
        if (
          audience &&
          rows.some((collection) => collection.dataKind !== "audience")
        ) {
          setError(copy.import.mixedTypesError);
          return;
        }
        if (audience) {
          const types = [
            ...new Set(
              rows
                .map((collection) => collection.audienceType)
                .filter((value): value is AudienceType => !!value),
            ),
          ];
          const owners = [
            ...new Set(
              rows
                .map((collection) =>
                  collection.audienceOwner?.replace(/^@/, "").toLowerCase(),
                )
                .filter((value): value is string => !!value),
            ),
          ];
          if (owners.length > 1) {
            setError(copy.import.audienceOwnerMismatch);
            return;
          }
          setPreview(rows);
          setAudienceType(types.length === 1 ? types[0] : "");
          setAudienceOwner(
            rows.find((collection) => collection.audienceOwner)
              ?.audienceOwner || "",
          );
          return;
        }
        const issue = importMergeError(rows);
        if (issue) {
          setError(copy.import[issue]);
          return;
        }
        const nextKind = rows[0].type === "account" ? "account" : "keyword";
        setPreview(rows);
        setKind(nextKind);
        const compatible = existingCollections.filter(
          (collection) =>
            collection.dataKind !== "audience" &&
            collection.type === nextKind &&
            importMergeError([...rows, collection]) === null,
        );
        const idMatched =
          nextKind === "account"
            ? compatible
                .filter(
                  (collection) =>
                    sharedAccountUserIds([...rows, collection]).length > 0,
                )
                .sort((a, b) =>
                  (b.importedAt || "").localeCompare(a.importedAt || ""),
                )
            : [];
        if (idMatched.length) setTargetId(idMatched[0].id);
        else if (compatible.length === 1) setTargetId(compatible[0].id);
      })
      .catch(() => setError(copy.import.failure));
  };
  const submit = async () => {
    if (!files.length) return;
    if (
      isAudience &&
      ((!audienceType &&
        preview.some((collection) => !collection.audienceType)) ||
        !audienceOwner.trim())
    ) {
      setError(copy.import.audienceRequired);
      return;
    }
    setLoading(true);
    try {
      await onImport(
        files,
        kind,
        title,
        matches.some((collection) => collection.id === targetId)
          ? targetId
          : undefined,
        audienceType || undefined,
        audienceOwner,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.import.failure);
    } finally {
      setLoading(false);
    }
  };
  const leftAction = onBack || onMenu;
  return (
    <section className="import-screen" aria-busy={loading}>
      {loading && (
        <div className="import-loading-layer" role="status">
          <span className="loading-spinner" />
          <b>{copy.import.loading}</b>
        </div>
      )}
      <header className="header">
        <button
          className="icon-button"
          onClick={leftAction}
          disabled={!leftAction}
          aria-label={onBack ? copy.detail.back : copy.menu}
        >
          {onBack ? <ChevronLeft /> : <Menu />}
        </button>
        <strong className="header-title">{copy.titles.import}</strong>
        <span />
      </header>
      <div className="import-content">
        <div className="import-intro">
          <div className="import-icon">
            <FileUp />
          </div>
          <h1>{copy.import.title}</h1>
          <p>{copy.import.body}</p>
        </div>
        <label className="drop-zone">
          <input
            type="file"
            accept=".csv,.xml,.json,.jsonl,.xlsx,.xls"
            multiple
            onChange={(event) => pick(event.target.files)}
          />
          {files.length ? (
            <>
              <b>{files.map((file) => file.name).join(", ")}</b>
              <span>
                {(
                  files.reduce((sum, file) => sum + file.size, 0) / 1024
                ).toFixed(1)}{" "}
                KB · {copy.import.changeFile}
              </span>
            </>
          ) : (
            <>
              <strong>⇧</strong>
              <b>{copy.import.chooseFile}</b>
              <span>CSV / XML / JSON / XLSX（複数選択可）</span>
            </>
          )}
        </label>
        {files.length > 0 && (
          <div className="import-options">
            {isAudience ? (
              <>
                <label>
                  {copy.import.audienceType}
                  <select
                    value={audienceType}
                    onChange={(event) =>
                      setAudienceType(event.target.value as AudienceType | "")
                    }
                  >
                    <option value="">—</option>
                    <option value="followers">
                      {copy.import.audienceFollowers}
                    </option>
                    <option value="following">
                      {copy.import.audienceFollowing}
                    </option>
                  </select>
                </label>
                <label>
                  {copy.import.audienceOwner}
                  <input
                    value={audienceOwner}
                    onChange={(event) => setAudienceOwner(event.target.value)}
                    placeholder={copy.import.audienceOwnerPlaceholder}
                  />
                </label>
              </>
            ) : (
              <label>
                {copy.import.kind}
                <select
                  value={kind}
                  onChange={(event) =>
                    setKind(event.target.value as CollectionType)
                  }
                >
                  <option value="account">{copy.labels.account}</option>
                  <option value="keyword">{copy.labels.keyword}</option>
                  <option value="hashtag">{copy.labels.hashtag}</option>
                </select>
              </label>
            )}
            <label>
              {copy.import.titleLabel}
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={copy.import.titlePlaceholder}
              />
            </label>
            {matches.length > 0 && (
              <label>
                {copy.import.mergeTarget}
                <select
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                >
                  <option value="">{copy.import.createNewCollection}</option>
                  {matches.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <button
          className="primary-button"
          disabled={!files.length || loading || !!error}
          onClick={submit}
        >
          {loading ? copy.import.loading : copy.import.submit}
        </button>
        <p className="privacy">{copy.import.privacy}</p>
        <details className="import-sources">
          <summary>{copy.import.sourcesTitle}</summary>
          <p>{copy.import.sourcesLead}</p>
          <ul className="import-source-list">
            <li>
              <a
                href="https://developer.x.com/en/docs/x-api"
                target="_blank"
                rel="noreferrer"
              >
                {copy.import.sourceOfficialTitle}
              </a>
              <em>{copy.import.sourceOfficialBody}</em>
            </li>
            <li>
              <a
                href="https://github.com/ha-3-et/xporter-extension"
                target="_blank"
                rel="noreferrer"
              >
                {copy.import.sourceXporterTitle}
              </a>
              <em>{copy.import.sourceXporterBody}</em>
            </li>
          </ul>
        </details>
      </div>
    </section>
  );
}

function SettingsView({
  theme,
  language,
  font,
  appLanguage,
  copy,
  setTheme,
  setLanguage,
  setFont,
  onClearBookmarks,
}: {
  theme: Theme;
  language: LanguageSetting;
  font: FontSetting;
  appLanguage: AppLanguage;
  copy: Copy;
  setTheme: (t: Theme) => void;
  setLanguage: (t: LanguageSetting) => void;
  setFont: (t: FontSetting) => void;
  onClearBookmarks: () => void;
}) {
  const [legalOpen, setLegalOpen] = useState<"terms" | "privacy" | null>(null);
  return (
    <section className="screen settings-screen">
      <small>{copy.settings.appearance}</small>
      <div className="setting-card">
        <span>
          <Sun size={19} /> {copy.settings.displayMode}
        </span>
        <select
          value={theme}
          onChange={(e) => setTheme(e.target.value as Theme)}
        >
          <option value="light">{copy.theme.light}</option>
          <option value="dark">{copy.theme.dark}</option>
          <option value="system">{copy.theme.system}</option>
        </select>
      </div>
      <div className="setting-card">
        <span>
          <Languages size={19} /> {copy.settings.language}
        </span>
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as LanguageSetting)}
        >
          <option value="auto">
            {copy.settings.autoRegion} ({messages[appLanguage].languageName})
          </option>
          <option value="ja">{messages.ja.languageName}</option>
          <option value="en">{messages.en.languageName}</option>
        </select>
      </div>
      <div className="setting-card">
        <span>
          <IconLetterCase stroke={2} size={19} /> {copy.settings.font}
        </span>
        <select
          value={font}
          onChange={(e) => setFont(e.target.value as FontSetting)}
        >
          <option value="noto">{copy.font.noto}</option>
          <option value="system">{copy.font.system}</option>
        </select>
      </div>
      <small>{copy.settings.legal}</small>
      <div className="setting-card">
        <span>
          <FileText size={19} /> {copy.settings.terms}
        </span>
        <button className="text-button" onClick={() => setLegalOpen("terms")}>
          {copy.legal.open}
        </button>
      </div>
      <div className="setting-card">
        <span>
          <FileText size={19} /> {copy.settings.privacyPolicy}
        </span>
        <button className="text-button" onClick={() => setLegalOpen("privacy")}>
          {copy.legal.open}
        </button>
      </div>
      <small>{copy.settings.localData}</small>
      <div className="setting-card">
        <span>
          <Bookmark size={19} /> {copy.nav.bookmarks}
        </span>
        <button className="danger-button" onClick={onClearBookmarks}>
          {copy.settings.delete}
        </button>
      </div>
      <p className="settings-note">{copy.settings.note}</p>
      {legalOpen === "terms" && (
        <LegalDialog
          title={copy.legal.termsTitle}
          sections={copy.legal.termsSections}
          closeLabel={copy.legal.close}
          onClose={() => setLegalOpen(null)}
        />
      )}
      {legalOpen === "privacy" && (
        <LegalDialog
          title={copy.legal.privacyTitle}
          sections={copy.legal.privacySections}
          closeLabel={copy.legal.close}
          onClose={() => setLegalOpen(null)}
        />
      )}
    </section>
  );
}
function LegalDialog({
  title,
  sections,
  closeLabel,
  onClose,
}: {
  title: string;
  sections: { heading: string; body: string }[];
  closeLabel: string;
  onClose: () => void;
}) {
  useBodyScrollLock();
  const { closing, close } = useAnimatedClose(onClose);
  return (
    <div
      className={`confirm-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="confirm-backdrop"
        aria-label={closeLabel}
        onClick={close}
      />
      <section
        className="legal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-title"
      >
        <header>
          <h2 id="legal-title">{title}</h2>
          <button
            className="icon-button"
            onClick={close}
            aria-label={closeLabel}
          >
            <X size={22} />
          </button>
        </header>
        <div className="legal-content">
          {sections.map((section) => (
            <section key={section.heading}>
              <h3>{section.heading}</h3>
              <p>{section.body}</p>
            </section>
          ))}
        </div>
        <button className="primary-button" onClick={close}>
          {closeLabel}
        </button>
      </section>
    </div>
  );
}
function InfoView({
  collections,
  collection,
  copy,
  locale,
  onSelect,
  onAddPost,
  onExportCsv,
  onSaveSource,
  onRemoveSource,
}: {
  collections: Collection[];
  collection: Collection;
  copy: Copy;
  locale: string;
  onSelect: (collectionId: string) => void;
  onAddPost: (collection: Collection) => void;
  onExportCsv: (collection: Collection) => void;
  onSaveSource: (
    collection: Collection,
    sourceText: string,
    reset?: boolean,
  ) => Promise<void>;
  onRemoveSource: (collection: Collection, sourceName: string) => void;
}) {
  const isJa = locale.toLowerCase().startsWith("ja");
  const [confirmRemoveSource, setConfirmRemoveSource] = useState<string | null>(
    null,
  );
  const loadedSources = useMemo(() => {
    const names = [
      ...new Set(
        collection.sourceName
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    return names.map((name) => {
      let linked = 0;
      let exclusive = 0;
      for (const post of collection.posts) {
        if (post.sourceNames?.includes(name)) {
          linked += 1;
          if (post.sourceNames.length === 1) exclusive += 1;
        }
      }
      return { name, linked, exclusive };
    });
  }, [collection.sourceName, collection.posts]);
  const dates = useMemo(
    () =>
      collection.posts
        .filter((p) => !!p.createdAt)
        .map((p) => ({
          createdAt: p.createdAt,
          ts: dateTimestamp(p.createdAt),
        }))
        .sort((a, b) => a.ts - b.ts)
        .map((item) => item.createdAt),
    [collection.posts],
  );
  const lazyGeneratedSource =
    !collection.sourceText && isLargeCollection(collection);
  const [sourceDraft, setSourceDraft] = useState(() =>
    lazyGeneratedSource ? "" : editableSourceText(collection),
  );
  const [sourceLoaded, setSourceLoaded] = useState(() => !lazyGeneratedSource);
  const [sourceError, setSourceError] = useState("");
  const [sourceSaving, setSourceSaving] = useState(false);
  const [sourceFullscreen, setSourceFullscreen] = useState(false);
  const hasStoredSource = !!collection.sourceText;
  useEffect(() => {
    const lazy = !collection.sourceText && isLargeCollection(collection);
    setSourceLoaded(!lazy);
    setSourceDraft(lazy ? "" : editableSourceText(collection));
    setSourceError("");
  }, [collection.id, collection.sourceText, collection.posts]);
  useEffect(() => {
    if (!sourceFullscreen) return;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [sourceFullscreen]);
  const saveSource = async (nextText = sourceDraft, reset = false) => {
    setSourceSaving(true);
    setSourceError("");
    try {
      await onSaveSource(collection, nextText, reset);
      setSourceDraft(nextText);
      return true;
    } catch (error) {
      setSourceError(
        `${copy.sourceEditor.error}${error instanceof Error ? `: ${error.message}` : ""}`,
      );
      return false;
    } finally {
      setSourceSaving(false);
    }
  };
  const resetSource = () => {
    const initial = originalSourceText(collection);
    void saveSource(initial, true);
  };
  const loadSourceEditor = () => {
    setSourceDraft(editableSourceText(collection));
    setSourceLoaded(true);
  };
  return (
    <section className="screen info-screen">
      <label className="info-selector">
        <span>{copy.infoLabels.target}</span>
        <select
          value={collection.id}
          onChange={(e) => onSelect(e.target.value)}
        >
          {collections.map((item) => (
            <option key={item.id} value={item.id}>
              {collectionDisplayTitle(item)}（
              {numberText(collectionItemCount(item), locale)}）
            </option>
          ))}
        </select>
      </label>
      <InfoRow
        label={copy.infoLabels.collection}
        value={collectionDisplayTitle(collection)}
      />
      <InfoRow
        label={copy.infoLabels.type}
        value={copy.labels[collection.type]}
      />
      <InfoRow
        label={
          collection.dataKind === "audience"
            ? copy.import.audienceListGroup
            : copy.infoLabels.posts
        }
        value={numberText(collectionItemCount(collection), locale)}
      />
      <InfoRow
        label={copy.infoLabels.period}
        value={
          dates.length
            ? `${absoluteDateText(dates[0], locale)} 〜 ${absoluteDateText(dates.at(-1)!, locale)}`
            : "—"
        }
      />
      <InfoRow label={copy.infoLabels.source} value={collection.sourceName} />
      <InfoRow
        label={copy.infoLabels.imported}
        value={dateText(collection.importedAt, locale)}
      />
      <InfoRow label={copy.infoLabels.format} value={collection.sourceFormat} />
      {collection.dataKind !== "audience" && loadedSources.length > 0 && (
        <section className="info-sources">
          <h3>{isJa ? "読み込んだファイル" : "Loaded files"}</h3>
          <div className="info-source-list">
            {loadedSources.map((src) => (
              <div className="info-source-row" key={src.name}>
                <div className="info-source-meta">
                  <b>{src.name}</b>
                  <small>
                    {src.linked > 0
                      ? isJa
                        ? `紐付き: ${src.linked.toLocaleString()}件（削除対象: ${src.exclusive.toLocaleString()}件）`
                        : `Linked: ${src.linked.toLocaleString()} (will delete: ${src.exclusive.toLocaleString()})`
                      : isJa
                        ? "紐付き情報なし（再取り込み後に件数表示）"
                        : "No per-post link info"}
                  </small>
                </div>
                <button
                  type="button"
                  className="info-source-delete"
                  disabled={src.linked === 0}
                  onClick={() => setConfirmRemoveSource(src.name)}
                >
                  {isJa ? "削除" : "Remove"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {confirmRemoveSource && (
        <ConfirmDialog
          title={
            isJa
              ? "このファイルのデータを削除しますか？"
              : "Remove data from this file?"
          }
          body={
            isJa
              ? `「${confirmRemoveSource}」にのみ含まれる投稿をこのコレクションから削除します（他ファイルにも含まれる投稿は残ります）。元のファイル自体は削除されません。`
              : `Posts exclusive to "${confirmRemoveSource}" will be removed from this collection. Posts also present in other files are kept. The file on disk is not deleted.`
          }
          confirmLabel={isJa ? "削除" : "Remove"}
          cancelLabel={isJa ? "キャンセル" : "Cancel"}
          onConfirm={() => {
            onRemoveSource(collection, confirmRemoveSource);
            setConfirmRemoveSource(null);
          }}
          onCancel={() => setConfirmRemoveSource(null)}
        />
      )}
      <div className="info-actions">
        {collection.dataKind !== "audience" && (
          <button
            className="primary-button"
            onClick={() => onAddPost(collection)}
          >
            {copy.infoActions.addPost}
          </button>
        )}
        <button
          className="secondary-button"
          onClick={() => onExportCsv(collection)}
        >
          {copy.infoActions.exportCsv}
        </button>
      </div>
      <section className="source-editor">
        <div className="source-editor-head">
          <h2>{copy.sourceEditor.title}</h2>
          {sourceLoaded && (
            <button
              className="text-button"
              onClick={() => setSourceFullscreen(true)}
            >
              {copy.sourceEditor.fullscreen}
            </button>
          )}
        </div>
        <p>{copy.sourceEditor.body}</p>
        {!hasStoredSource && (
          <p className="source-editor-note">{copy.sourceEditor.generated}</p>
        )}
        {!sourceLoaded ? (
          <div className="source-editor-lazy">
            <p>{copy.sourceEditor.largeGenerated}</p>
            <button className="secondary-button" onClick={loadSourceEditor}>
              {copy.sourceEditor.loadGenerated}
            </button>
          </div>
        ) : (
          <>
            <textarea
              spellCheck={false}
              value={sourceDraft}
              onChange={(e) => setSourceDraft(e.target.value)}
            />
            {sourceError && (
              <p className="source-editor-error">{sourceError}</p>
            )}
            <div className="source-editor-actions">
              <button
                className="secondary-button"
                disabled={sourceSaving}
                onClick={resetSource}
              >
                {copy.sourceEditor.reset}
              </button>
              <button
                className="primary-button"
                disabled={sourceSaving || !sourceDraft.trim()}
                onClick={() => void saveSource()}
              >
                {copy.sourceEditor.save}
              </button>
            </div>
          </>
        )}
      </section>
      {sourceFullscreen && sourceLoaded && (
        <SourceEditorFullscreen
          copy={copy}
          format={collection.sourceFormat}
          value={sourceDraft}
          error={sourceError}
          saving={sourceSaving}
          onChange={setSourceDraft}
          onClose={() => setSourceFullscreen(false)}
          onReset={resetSource}
          onSave={(nextValue) => saveSource(nextValue)}
        />
      )}
    </section>
  );
}

function CsvTableEditor({
  copy,
  value,
  onChange,
}: {
  copy: Copy;
  value: string;
  onChange: (value: string) => void;
}) {
  const [table, setTable] = useState<CsvTableData | null>(null);
  const [visibleRows, setVisibleRows] = useState(100);
  const [windowStart, setWindowStart] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeSearchResult, setActiveSearchResult] = useState(0);
  const [deletingRowIndex, setDeletingRowIndex] = useState<number | null>(null);
  const initialValue = useRef(value);
  const findInputRef = useRef<HTMLInputElement>(null);
  const cellRefs = useRef(
    new Map<string, HTMLInputElement | HTMLTextAreaElement>(),
  );
  useEffect(() => {
    let parseFrame = 0;
    const initialFrame = window.requestAnimationFrame(() => {
      parseFrame = window.requestAnimationFrame(() =>
        setTable(csvTextToTable(initialValue.current)),
      );
    });
    return () => {
      window.cancelAnimationFrame(initialFrame);
      window.cancelAnimationFrame(parseFrame);
    };
  }, []);
  const columnKind = (header: string) =>
    /本文|text|tweet|body|content/i.test(header)
      ? "text"
      : /url|リンク|メディア|media|image|video/i.test(header)
        ? "url"
        : /日付|date|time|日時/i.test(header)
          ? "date"
          : /数|count|いいね|返信|リポスト|表示|bookmark|like|view|reply|retweet/i.test(
                header,
              )
            ? "number"
            : "default";
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const normalizedSearchTerm = normalizeSearchText(deferredSearchTerm.trim());
  const searchResults = useMemo<CsvSearchResult[]>(() => {
    if (!normalizedSearchTerm || !table) return [];
    const matches: CsvSearchResult[] = [];
    table.headers.forEach((header, columnIndex) => {
      if (normalizeSearchText(header).includes(normalizedSearchTerm))
        matches.push({
          key: `header-${columnIndex}`,
          rowIndex: -1,
          columnIndex,
          header: true,
        });
    });
    table.rows.forEach((row, rowIndex) =>
      row.forEach((cell, columnIndex) => {
        if (normalizeSearchText(cell ?? "").includes(normalizedSearchTerm))
          matches.push({
            key: `cell-${rowIndex}-${columnIndex}`,
            rowIndex,
            columnIndex,
            header: false,
          });
      }),
    );
    return matches;
  }, [normalizedSearchTerm, table]);
  const searchResultKeys = useMemo(
    () => new Set(searchResults.map((result) => result.key)),
    [searchResults],
  );
  const activeSearchKey = searchResults[activeSearchResult]?.key;
  const scrollToSearchResult = useCallback(
    (index: number) => {
      const result = searchResults[index];
      if (!result || !table) return;
      if (
        !result.header &&
        (result.rowIndex < windowStart ||
          result.rowIndex >= windowStart + visibleRows)
      ) {
        const nextStart = Math.max(
          0,
          Math.min(result.rowIndex - 25, Math.max(0, table.rows.length - 100)),
        );
        setWindowStart(nextStart);
        setVisibleRows(Math.min(100, table.rows.length - nextStart));
      }
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => {
          cellRefs.current.get(result.key)?.scrollIntoView({
            behavior: "smooth",
            block: "center",
            inline: "center",
          });
        }),
      );
    },
    [searchResults, table, visibleRows, windowStart],
  );
  const navigateSearch = (offset: number) => {
    if (!searchResults.length) return;
    const next =
      (activeSearchResult + offset + searchResults.length) %
      searchResults.length;
    setActiveSearchResult(next);
    scrollToSearchResult(next);
  };
  const openSearch = useCallback(() => {
    setSearchOpen(true);
    window.requestAnimationFrame(() => findInputRef.current?.focus());
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openSearch]);
  useEffect(() => {
    setActiveSearchResult(0);
    if (searchResults.length) scrollToSearchResult(0);
  }, [deferredSearchTerm, searchResults.length, scrollToSearchResult]);
  if (!table)
    return (
      <div className="csv-table-loading" aria-label="Loading CSV table">
        <span />
      </div>
    );
  const commit = (next: CsvTableData) => {
    setTable(next);
    onChange(csvTableToText(next));
  };
  const updateHeader = (index: number, value: string) =>
    commit({
      ...table,
      headers: table.headers.map((header, i) => (i === index ? value : header)),
    });
  const updateCell = (rowIndex: number, columnIndex: number, value: string) =>
    commit({
      ...table,
      rows: table.rows.map((row, i) =>
        i === rowIndex
          ? row.map((cell, j) => (j === columnIndex ? value : cell))
          : row,
      ),
    });
  const addRow = () => {
    const next = {
      ...table,
      rows: [...table.rows, table.headers.map(() => "")],
    };
    const nextStart = Math.max(0, next.rows.length - 100);
    setWindowStart(nextStart);
    setVisibleRows(Math.min(100, next.rows.length - nextStart));
    commit(next);
  };
  const deleteRow = (rowIndex: number) => {
    commit({ ...table, rows: table.rows.filter((_, i) => i !== rowIndex) });
    setDeletingRowIndex(null);
  };
  const addColumn = () => {
    const nextIndex = table.headers.length + 1;
    commit({
      headers: [...table.headers, `列${nextIndex}`],
      rows: table.rows.map((row) => [...row, ""]),
    });
  };
  const shownRows = table.rows.slice(windowStart, windowStart + visibleRows);
  return (
    <div className="csv-table-editor">
      {searchOpen && (
        <div className="csv-table-find" role="search" aria-label="CSVを検索">
          <Search size={18} aria-hidden="true" />
          <input
            ref={findInputRef}
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                navigateSearch(event.shiftKey ? -1 : 1);
              }
              if (event.key === "Escape") {
                setSearchOpen(false);
                setSearchTerm("");
              }
            }}
            placeholder="内容を検索"
          />
          <span>
            {normalizedSearchTerm
              ? `${Math.min(activeSearchResult + 1, searchResults.length)}/${searchResults.length}`
              : "0/0"}
          </span>
          <button
            type="button"
            onClick={() => navigateSearch(-1)}
            disabled={!searchResults.length}
            aria-label="前の検索結果"
          >
            <ChevronUp size={18} />
          </button>
          <button
            type="button"
            onClick={() => navigateSearch(1)}
            disabled={!searchResults.length}
            aria-label="次の検索結果"
          >
            <ChevronDown size={18} />
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchTerm("");
            }}
            aria-label="検索を閉じる"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <div className="csv-table-toolbar">
        <span>
          {numberText(table.rows.length, "ja-JP")} 行 ·{" "}
          {numberText(table.headers.length, "ja-JP")} 列
        </span>
        <button
          type="button"
          className="csv-table-find-button"
          onClick={openSearch}
          aria-label="内容を検索"
        >
          <Search size={17} />
          検索
        </button>
        <button type="button" className="secondary-button" onClick={addColumn}>
          列を追加
        </button>
        <button type="button" className="secondary-button" onClick={addRow}>
          行を追加
        </button>
      </div>
      <div className="csv-table-wrap">
        <table className="csv-table">
          <thead>
            <tr>
              <th className="csv-row-number">#</th>
              {table.headers.map((header, columnIndex) => {
                const key = `header-${columnIndex}`;
                const matchClass = searchResultKeys.has(key)
                  ? ` csv-search-match${activeSearchKey === key ? " csv-search-active" : ""}`
                  : "";
                return (
                  <th
                    className={`csv-col-${columnKind(header)}${matchClass}`}
                    key={key}
                  >
                    <input
                      ref={(node) => {
                        if (node) cellRefs.current.set(key, node);
                        else cellRefs.current.delete(key);
                      }}
                      value={header}
                      onChange={(e) =>
                        updateHeader(columnIndex, e.target.value)
                      }
                      aria-label={`列${columnIndex + 1}`}
                    />
                  </th>
                );
              })}
              <th className="csv-row-actions" aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {shownRows.map((row, rowIndex) => (
              <tr key={`row-${windowStart + rowIndex}`}>
                <th className="csv-row-number">{windowStart + rowIndex + 1}</th>
                {table.headers.map((header, columnIndex) => {
                  const key = `cell-${windowStart + rowIndex}-${columnIndex}`;
                  const matchClass = searchResultKeys.has(key)
                    ? ` csv-search-match${activeSearchKey === key ? " csv-search-active" : ""}`
                    : "";
                  return (
                    <td
                      className={`csv-col-${columnKind(header)}${matchClass}`}
                      key={`${windowStart + rowIndex}-${columnIndex}`}
                    >
                      <textarea
                        ref={(node) => {
                          if (node) cellRefs.current.set(key, node);
                          else cellRefs.current.delete(key);
                        }}
                        value={row[columnIndex] ?? ""}
                        onChange={(e) =>
                          updateCell(
                            windowStart + rowIndex,
                            columnIndex,
                            e.target.value,
                          )
                        }
                      />
                    </td>
                  );
                })}
                <td className="csv-row-actions">
                  <button
                    type="button"
                    onClick={() => setDeletingRowIndex(windowStart + rowIndex)}
                    aria-label={`${windowStart + rowIndex + 1}行目を削除`}
                  >
                    削除
                  </button>
                </td>
              </tr>
            ))}
            {!table.rows.length && (
              <tr>
                <td
                  className="csv-table-empty"
                  colSpan={table.headers.length + 2}
                >
                  行がありません。行を追加してください。
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {(windowStart > 0 || windowStart + visibleRows < table.rows.length) && (
          <div className="csv-table-more">
            {windowStart > 0 && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  const nextStart = Math.max(0, windowStart - 200);
                  setWindowStart(nextStart);
                  setVisibleRows(Math.min(100, table.rows.length - nextStart));
                }}
              >
                前の200行を表示
              </button>
            )}
            {windowStart + visibleRows < table.rows.length && (
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  setVisibleRows((rows) =>
                    Math.min(rows + 200, table.rows.length - windowStart),
                  )
                }
              >
                さらに200行を表示
              </button>
            )}
          </div>
        )}
      </div>
      {deletingRowIndex !== null && (
        <ConfirmDialog
          title={copy.confirm.deleteRowTitle}
          body={copy.confirm.deleteRowBody(deletingRowIndex + 1)}
          confirmLabel={copy.confirm.deleteAction}
          cancelLabel={copy.confirm.cancelAction}
          onConfirm={() => deleteRow(deletingRowIndex)}
          onCancel={() => setDeletingRowIndex(null)}
        />
      )}
    </div>
  );
}

function SourceEditorFullscreen({
  copy,
  format,
  value,
  error,
  saving,
  onChange,
  onClose,
  onReset,
  onSave,
}: {
  copy: Copy;
  format: Collection["sourceFormat"];
  value: string;
  error: string;
  saving: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onReset: () => void;
  onSave: (value: string) => Promise<boolean>;
}) {
  const isCsv = format === "CSV";
  useBodyScrollLock();
  const latestValue = useRef(value);
  useEffect(() => {
    latestValue.current = value;
  }, [value]);
  const updateValue = (nextValue: string) => {
    latestValue.current = nextValue;
    onChange(nextValue);
  };
  const saveAndClose = async () => {
    const saved = await onSave(latestValue.current);
    if (saved) onClose();
  };
  return (
    <div
      className="source-fullscreen-layer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-fullscreen-title"
    >
      <header className="source-fullscreen-header">
        <button
          className="icon-button"
          onClick={onClose}
          aria-label={copy.sourceEditor.closeFullscreen}
        >
          <X size={22} />
        </button>
        <h2 id="source-fullscreen-title">{copy.sourceEditor.title}</h2>
        <button
          className="profile-save-button"
          disabled={saving || !value.trim()}
          onClick={() => void saveAndClose()}
        >
          {saving ? copy.import.loading : copy.sourceEditor.save}
        </button>
      </header>
      {isCsv ? (
        <CsvTableEditor copy={copy} value={value} onChange={updateValue} />
      ) : (
        <textarea
          spellCheck={false}
          value={value}
          onChange={(e) => updateValue(e.target.value)}
          autoFocus
        />
      )}
      <footer className="source-fullscreen-footer">
        {error && <p className="source-editor-error">{error}</p>}
        <button
          className="secondary-button"
          disabled={saving}
          onClick={onReset}
        >
          {copy.sourceEditor.reset}
        </button>
      </footer>
    </div>
  );
}
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-row">
      <small>{label}</small>
      <span>{value}</span>
    </div>
  );
}
function Scrim({ onClick }: { onClick: () => void }) {
  return <div className="scrim" role="presentation" onClick={onClick} />;
}
function AdvancedSearchDialog({
  copy,
  filters,
  setFilters,
  onClose,
  onSearch,
}: {
  copy: Copy;
  filters: AdvancedSearchFilters;
  setFilters: (filters: AdvancedSearchFilters) => void;
  onClose: () => void;
  onSearch: () => void;
}) {
  useBodyScrollLock();
  const update = (
    key: "minReplies" | "minLikes" | "minReposts" | "since" | "until",
    value: string,
  ) => setFilters({ ...filters, [key]: value });
  const { closing, close } = useAnimatedClose(onClose);
  return (
    <div className={`advanced-layer ${closing ? "modal-exiting" : ""}`}>
      <button
        className="advanced-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <section
        className="advanced-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="advanced-title"
      >
        <header className="advanced-header">
          <button
            className="icon-button"
            onClick={close}
            aria-label={copy.cancel}
          >
            <X size={22} />
          </button>
          <h2 id="advanced-title">{copy.advancedSearch.title}</h2>
          <button className="advanced-search-button" onClick={onSearch}>
            {copy.search}
          </button>
        </header>
        <div className="advanced-content">
          <h3>{copy.advancedSearch.filters}</h3>
          <label className="advanced-checkbox-field">
            <input
              type="checkbox"
              checked={filters.includeReposts}
              onChange={(e) =>
                setFilters({ ...filters, includeReposts: e.target.checked })
              }
            />
            <span>{copy.advancedSearch.includeReposts}</span>
          </label>
          <h3>{copy.advancedSearch.engagement}</h3>
          <AdvancedNumberField
            value={filters.minReplies}
            onChange={(v) => update("minReplies", v)}
            placeholder={copy.advancedSearch.minReplies}
            help={copy.advancedSearch.exampleReplies}
          />
          <AdvancedNumberField
            value={filters.minLikes}
            onChange={(v) => update("minLikes", v)}
            placeholder={copy.advancedSearch.minLikes}
            help={copy.advancedSearch.exampleLikes}
          />
          <AdvancedNumberField
            value={filters.minReposts}
            onChange={(v) => update("minReposts", v)}
            placeholder={copy.advancedSearch.minReposts}
            help={copy.advancedSearch.exampleReposts}
          />
          <h3>{copy.advancedSearch.dates}</h3>
          <label className="advanced-date-field">
            <span>{copy.advancedSearch.since}</span>
            <input
              type="date"
              value={filters.since}
              onChange={(e) => update("since", e.target.value)}
            />
          </label>
          <label className="advanced-date-field">
            <span>{copy.advancedSearch.until}</span>
            <input
              type="date"
              value={filters.until}
              onChange={(e) => update("until", e.target.value)}
            />
          </label>
          <button
            className="advanced-clear"
            onClick={() =>
              setFilters({
                ...emptyAdvancedFilters,
                includeReposts: filters.includeReposts,
              })
            }
          >
            {copy.advancedSearch.clear}
          </button>
        </div>
      </section>
    </div>
  );
}
function AdvancedNumberField({
  value,
  onChange,
  placeholder,
  help,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  help: string;
}) {
  return (
    <label className="advanced-number-field">
      <input
        type="number"
        min="0"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <small>{help}</small>
    </label>
  );
}
function AddPostDialog({
  collection,
  copy,
  appLanguage,
  onSave,
  onCancel,
}: {
  collection: Collection;
  copy: Copy;
  appLanguage: AppLanguage;
  onSave: (collection: Collection, draft: ManualPostDraft) => void;
  onCancel: () => void;
}) {
  useBodyScrollLock();
  const [draft, setDraft] = useState<ManualPostDraft>({
    text: "",
    postUrl: "",
    createdAt: toLocalDateTimeInputValue(),
    type: "tweet",
    language: appLanguage,
    mediaUrls: "",
    replyCount: "",
    repostCount: "",
    likeCount: "",
    quoteCount: "",
    bookmarkCount: "",
    viewCount: "",
  });
  const update = (key: keyof ManualPostDraft, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));
  const typeLabels =
    appLanguage === "ja"
      ? {
          tweet: "ツイート",
          reply: "返信",
          quote: "引用",
          repost: "リツイート",
        }
      : { tweet: "Tweet", reply: "Reply", quote: "Quote", repost: "Retweet" };
  const { closing, close } = useAnimatedClose(onCancel);
  return (
    <div
      className={`confirm-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="confirm-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <form
        className="post-form-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-post-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.text.trim()) onSave(collection, draft);
        }}
      >
        <header>
          <h2 id="add-post-title">{copy.addPost.title}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label={copy.cancel}
          >
            <X size={22} />
          </button>
        </header>
        <label className="post-form-full">
          <span>{copy.addPost.text}</span>
          <textarea
            value={draft.text}
            onChange={(e) => update("text", e.target.value)}
            placeholder={copy.addPost.textPlaceholder}
          />
        </label>
        <label className="post-form-full">
          <span>{copy.addPost.postUrl}</span>
          <input
            value={draft.postUrl}
            onChange={(e) => update("postUrl", e.target.value)}
            placeholder={copy.addPost.postUrlPlaceholder}
          />
        </label>
        <div className="post-form-grid">
          <label>
            <span>{copy.addPost.createdAt}</span>
            <input
              type="datetime-local"
              value={draft.createdAt}
              onChange={(e) => update("createdAt", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.addPost.type}</span>
            <select
              value={draft.type}
              onChange={(e) => update("type", e.target.value as PostType)}
            >
              <option value="tweet">{typeLabels.tweet}</option>
              <option value="reply">{typeLabels.reply}</option>
              <option value="quote">{typeLabels.quote}</option>
              <option value="repost">{typeLabels.repost}</option>
            </select>
          </label>
          <label>
            <span>{copy.addPost.language}</span>
            <input
              value={draft.language}
              onChange={(e) => update("language", e.target.value)}
              placeholder="ja"
            />
          </label>
          <label>
            <span>{copy.addPost.viewCount}</span>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={draft.viewCount}
              onChange={(e) => update("viewCount", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.addPost.replyCount}</span>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={draft.replyCount}
              onChange={(e) => update("replyCount", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.addPost.repostCount}</span>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={draft.repostCount}
              onChange={(e) => update("repostCount", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.addPost.likeCount}</span>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={draft.likeCount}
              onChange={(e) => update("likeCount", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.addPost.quoteCount}</span>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={draft.quoteCount}
              onChange={(e) => update("quoteCount", e.target.value)}
            />
          </label>
          <label>
            <span>{copy.addPost.bookmarkCount}</span>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={draft.bookmarkCount}
              onChange={(e) => update("bookmarkCount", e.target.value)}
            />
          </label>
        </div>
        <label className="post-form-full">
          <span>{copy.addPost.mediaUrls}</span>
          <textarea
            className="media-url-textarea"
            value={draft.mediaUrls}
            onChange={(e) => update("mediaUrls", e.target.value)}
            placeholder="https://pbs.twimg.com/media/..."
          />
          <small>{copy.addPost.mediaHelp}</small>
        </label>
        <div className="post-form-actions">
          <button type="button" className="confirm-cancel" onClick={close}>
            {copy.cancel}
          </button>
          <button
            type="submit"
            className="rename-save"
            disabled={!draft.text.trim()}
          >
            {copy.addPost.save}
          </button>
        </div>
      </form>
    </div>
  );
}
function RenameCollectionDialog({
  copy,
  value,
  onChange,
  onSave,
  onCancel,
}: {
  copy: Copy;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  useBodyScrollLock();
  const { closing, close } = useAnimatedClose(onCancel);
  return (
    <div
      className={`confirm-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="confirm-backdrop"
        aria-label={copy.cancel}
        onClick={close}
      />
      <form
        className="rename-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-title"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <h2 id="rename-title">{copy.renameCollection}</h2>
        <label>
          <span>{copy.renameCollectionPrompt}</span>
          <input value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
        <div className="rename-actions">
          <button type="button" className="confirm-cancel" onClick={close}>
            {copy.cancel}
          </button>
          <button
            type="submit"
            className="rename-save"
            disabled={!value.trim()}
          >
            {copy.renameCollection}
          </button>
        </div>
      </form>
    </div>
  );
}
function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useBodyScrollLock();
  const { closing, close } = useAnimatedClose(onCancel);
  return (
    <div
      className={`confirm-layer ${closing ? "modal-exiting" : ""}`}
      role="presentation"
    >
      <button
        className="confirm-backdrop"
        aria-label={cancelLabel}
        onClick={close}
      />
      <section
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
      >
        <h2 id="confirm-title">{title}</h2>
        <p>{body}</p>
        <div className="confirm-actions">
          <button className="confirm-delete" onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button className="confirm-cancel" onClick={close}>
            {cancelLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
function PostDetail({
  post,
  collection,
  copy,
  locale,
  bookmarked,
  onBack,
  onBookmark,
  onDetail,
  onMediaOpen,
  onCopy,
}: {
  post: Post;
  collection?: Collection;
  copy: Copy;
  locale: string;
  bookmarked: boolean;
  onBack: () => void;
  onBookmark: (p: Post) => void;
  onDetail: (p: Post) => void;
  onMediaOpen: (post: Post, index: number) => void;
  onCopy: (value: string, message: string) => void;
}) {
  const article = postArticleInfo(post);
  const isArticle = !!article;
  return (
    <div className={`detail ${isArticle ? "article-detail" : ""}`}>
      <header className="header detail-header">
        <button
          className="icon-button detail-back"
          onClick={onBack}
          aria-label={copy.detail.back}
        >
          <BackIcon />
        </button>
        <strong className="header-title">
          {isArticle ? "記事" : copy.detail.title}
        </strong>
        {isArticle && article?.url ? (
          <a
            className="icon-button"
            href={article.url}
            target="_blank"
            rel="noreferrer"
            aria-label={copy.postMenu.openUrl}
          >
            <ExternalLink size={20} />
          </a>
        ) : (
          <span />
        )}
      </header>
      <div className="detail-content">
        {isArticle ? (
          <ArticleDetailPost
            post={post}
            collection={collection}
            copy={copy}
            locale={locale}
            avatarUrl={postAvatarSrc(
              collection?.accountProfile,
              post,
              collection?.accountProfile?.username,
            )}
            fallbackDisplayName={
              collection?.accountProfile?.displayName || collection?.title
            }
            fallbackUsername={collection?.accountProfile?.username}
            bookmarked={bookmarked}
            onBookmark={onBookmark}
            onCopy={onCopy}
          />
        ) : (
          <DetailPost
            post={post}
            collection={collection}
            copy={copy}
            locale={locale}
            avatarUrl={postAvatarSrc(
              collection?.accountProfile,
              post,
              collection?.accountProfile?.username,
            )}
            fallbackDisplayName={
              collection?.accountProfile?.displayName || collection?.title
            }
            fallbackUsername={collection?.accountProfile?.username}
            bookmarked={bookmarked}
            onBookmark={onBookmark}
            onDetail={onDetail}
            onMediaOpen={onMediaOpen}
            onCopy={onCopy}
          />
        )}
      </div>
    </div>
  );
}

function ArticleDetailPost({
  post,
  collection,
  copy,
  locale,
  avatarUrl,
  fallbackDisplayName,
  fallbackUsername,
  bookmarked,
  onBookmark,
  onCopy,
}: {
  post: Post;
  collection?: Collection;
  copy: Copy;
  locale: string;
  avatarUrl?: string;
  fallbackDisplayName?: string;
  fallbackUsername?: string;
  bookmarked: boolean;
  onBookmark: (p: Post) => void;
  onCopy: (value: string, message: string) => void;
}) {
  const username = post.username || fallbackUsername;
  registerPostAvatarFallbacks(post, avatarUrl);
  const authorName = displayAuthorName(
    post,
    copy,
    fallbackDisplayName,
    fallbackUsername,
  );
  const article = postArticleInfo(post);
  const hero = articleHeroMedia(post);
  const title = article?.title || postTextWithoutArticleUrl(post);
  const paragraphs = articleParagraphs(article?.body);
  const url = postCanonicalUrl(post, fallbackUsername);
  const count = (n?: number) => compactNonZero(n, locale);
  return (
    <article className="article-detail-post">
      <div className="article-detail-author">
        <div className="avatar">
          <img
            src={profileIconSrc(avatarUrl)}
            alt=""
            onError={(e) => useDefaultProfileIcon(e.currentTarget)}
          />
        </div>
        <div>
          <b>{authorName}</b>
          {username && <span>@{username.replace(/^@/, "")}</span>}
        </div>
        <PostMoreMenu
          post={post}
          copy={copy}
          fallbackUsername={username}
          onCopy={onCopy}
        />
      </div>
      {hero && <img className="article-detail-hero" src={hero.url} alt="" />}
      <h1>{title}</h1>
      <div className="detail-actions article-detail-actions">
        <span>
          <PostActionIcon name="reply" /> {count(post.replyCount)}
        </span>
        <span>
          <PostActionIcon name="retweet" /> {count(post.repostCount)}
        </span>
        <span>
          <PostActionIcon name="like" /> {count(post.likeCount)}
        </span>
        <span>
          <PostActionIcon name="impression" /> {compact(post.viewCount, locale)}
        </span>
        <button
          onClick={() => onBookmark(post)}
          className={bookmarked ? "marked" : ""}
          aria-label={copy.nav.bookmarks}
        >
          <PostBookmarkIcon marked={bookmarked} />
        </button>
        {url && <PostShareMenu url={url} copy={copy} onCopy={onCopy} />}
      </div>
      {paragraphs.length ? (
        <div className="article-body">
          {paragraphs.map((paragraph, index) => (
            <p key={index}>
              {renderPostText(paragraph, urlsWithoutArticleUrl(post))}
            </p>
          ))}
        </div>
      ) : (
        <p className="article-body">
          {renderPostText(
            postTextWithoutArticleUrl(post),
            urlsWithoutArticleUrl(post),
          )}
        </p>
      )}
    </article>
  );
}
function DetailPost({
  post,
  collection,
  copy,
  locale,
  avatarUrl,
  fallbackDisplayName,
  fallbackUsername,
  bookmarked,
  onBookmark,
  onDetail,
  onMediaOpen,
  onCopy,
}: {
  post: Post;
  collection?: Collection;
  copy: Copy;
  locale: string;
  avatarUrl?: string;
  fallbackDisplayName?: string;
  fallbackUsername?: string;
  bookmarked: boolean;
  onBookmark: (p: Post) => void;
  onDetail: (p: Post) => void;
  onMediaOpen: (post: Post, index: number) => void;
  onCopy: (value: string, message: string) => void;
}) {
  const repost = resolveRepostDisplay(
    post,
    collection,
    copy,
    fallbackDisplayName,
    fallbackUsername,
  );
  const displayAvatarUrl = repost ? repost.originalAvatarUrl : avatarUrl;
  const username = repost
    ? repost.originalUsername
    : post.username || fallbackUsername;
  if (!repost) registerPostAvatarFallbacks(post, avatarUrl);
  const count = (n?: number) => compactNonZero(n, locale);
  const url = postCanonicalUrl(post, fallbackUsername);
  const authorName = repost
    ? repost.originalAuthorName
    : displayAuthorName(post, copy, fallbackDisplayName, fallbackUsername);
  const displayText = repost ? repost.originalText : post.text;
  const displayCreatedAt = repost ? repost.originalCreatedAt : post.createdAt;
  const visibleHashtags = hashtagsNotInText(displayText, post.hashtags);
  const replyingTo = repost ? "" : replyTargetUsername(post);
  const parentAvatarUrl = relatedPostAvatarUrl(
    post.repliedPost,
    post,
    avatarUrl,
    fallbackUsername,
  );
  const quoteAvatarUrl = relatedPostAvatarUrl(
    post.quotedPost,
    post,
    avatarUrl,
    fallbackUsername,
    displayAvatarUrl,
    username,
  );
  const quotedLinkedPost = findQuotedPostInCollection(
    post.quotedPost,
    collection,
    post,
    fallbackUsername,
  );
  return (
    <article className={`detail-post ${repost ? "repost-detail-post" : ""}`}>
      {repost && <RepostNotice name={repost.reposterName} locale={locale} />}
      {post.repliedPost && (
        <div className="detail-reply-parent">
          <ReplyParentPost
            post={post.repliedPost}
            copy={copy}
            locale={locale}
            avatarUrl={parentAvatarUrl}
          />
        </div>
      )}
      <div className="detail-post-author">
        {repost?.originalUsername ? (
          <a
            className="avatar avatar-link"
            href={`https://x.com/${encodeURIComponent(repost.originalUsername.replace(/^@/, ""))}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`@${repost.originalUsername.replace(/^@/, "")}`}
          >
            <img
              src={profileIconSrc(displayAvatarUrl)}
              alt=""
              onError={(e) => useDefaultProfileIcon(e.currentTarget)}
            />
          </a>
        ) : (
          <div className="avatar">
            <img
              src={profileIconSrc(displayAvatarUrl)}
              alt=""
              onError={(e) => useDefaultProfileIcon(e.currentTarget)}
            />
          </div>
        )}
        <div className="detail-author-text">
          <b>{authorName}</b>
          {username && <span>@{username.replace(/^@/, "")}</span>}
        </div>
        <PostMoreMenu
          post={post}
          copy={copy}
          fallbackUsername={username}
          onCopy={onCopy}
        />
      </div>
      {replyingTo && <ReplyToNotice username={replyingTo} locale={locale} />}
      <p className="detail-post-text">
        {renderPostText(displayText, repost?.urls || post.urls, {
          hideTrailingShortUrls: Boolean(
            (repost?.media?.length ? repost.media : post.media)?.length ||
              post.quotedPost,
          ),
          hideStatusUrls: Boolean(post.quotedPost),
        })}
      </p>
      {visibleHashtags.length ? (
        <div className="hashtags">
          {visibleHashtags.map((h) => (
            <span key={h}>#{h.replace(/^#/, "")}</span>
          ))}
        </div>
      ) : null}
      {(repost?.media?.length ? repost.media : post.media)?.length ? (
        <MediaGrid
          media={(repost?.media?.length ? repost.media : post.media)!}
          copy={copy}
          postUrl={url}
          onMediaOpen={(index) =>
            onMediaOpen(
              repost?.media?.length && repost.media !== post.media
                ? { ...post, media: repost.media }
                : post,
              index,
            )
          }
        />
      ) : null}
      {post.quotedPost && (
        <QuotedPostCard
          post={post.quotedPost}
          copy={copy}
          locale={locale}
          avatarUrl={quoteAvatarUrl}
          linkedPost={quotedLinkedPost}
          onDetail={onDetail}
        />
      )}
      <DetailMeta
        createdAt={displayCreatedAt}
        viewCount={repost ? repost.viewCount : post.viewCount}
        locale={locale}
      />
      <div className="detail-actions">
        <span>
          <PostActionIcon name="reply" />{" "}
          {count(repost ? repost.replyCount : post.replyCount)}
        </span>
        <span>
          <PostActionIcon name="retweet" />{" "}
          {count(repost ? repost.repostCount : post.repostCount)}
        </span>
        <span>
          <PostActionIcon name="like" />{" "}
          {count(repost ? repost.likeCount : post.likeCount)}
        </span>
        <button
          onClick={() => onBookmark(post)}
          className={bookmarked ? "marked" : ""}
          aria-label={copy.nav.bookmarks}
        >
          <PostBookmarkIcon marked={bookmarked} />
        </button>
        {url && <PostShareMenu url={url} copy={copy} onCopy={onCopy} />}
      </div>
    </article>
  );
}
function EmptyState({ copy, onImport }: { copy: Copy; onImport: () => void }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <FileUp />
      </div>
      <h2>{copy.empty.title}</h2>
      <p>{copy.empty.body}</p>
      <button className="primary-button" onClick={onImport}>
        {copy.empty.action}
      </button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  navigator.serviceWorker
    .register(`${publicBase}sw.js`, { updateViaCache: "none" })
    .catch(() => undefined);
