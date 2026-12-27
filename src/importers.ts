import Papa from 'papaparse'
import { createId } from './id'
import type { AudienceType, AudienceUser, Collection, CollectionType, EmbeddedPost, ImportResult, Media, Post, PostType, Profile } from './types'

type Row = Record<string, string>
const text = (row: Row, key: string) => (row[key] ?? '').trim()
const id = (value: string) => value.trim().replace(/^'/, '')
const contentText = (row: Row, key: string) => text(row, key).replace(/^'(?=@)/, '')
const number = (value: string): number | undefined => {
  const normalized = value.replace(/[,_\s]/g, '')
  if (!normalized) return undefined
  const result = Number(normalized)
  return Number.isFinite(result) ? result : undefined
}
const values = (value: string) => value.split(/[|,\n]/).map(v => v.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
const cleanMediaUrl = (value: string) => value
  .trim()
  .replace(/^['"]|['"]$/g, '')
  .replace(/&amp;/gi, '&')
  .replace(/\\([_()*[\]{}])/g, '$1')
const mediaValues = (value: string) => values(value).map(cleanMediaUrl).filter(Boolean)
const normalizeDate = (value: string) => {
  const raw = value.trim()
  if (!raw) return ''
  const jp = /^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw)
  if (jp) return `${jp[1]}-${jp[2].padStart(2, '0')}-${jp[3].padStart(2, '0')}T${(jp[4] || '00').padStart(2, '0')}:${jp[5] || '00'}:${jp[6] || '00'}`
  const slash = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw)
  if (slash) return `${slash[1]}-${slash[2].padStart(2, '0')}-${slash[3].padStart(2, '0')}T${(slash[4] || '00').padStart(2, '0')}:${slash[5] || '00'}:${slash[6] || '00'}`
  return raw.includes('T') ? raw : raw.replace(/^([\d-]+)\s+/, '$1T')
}
const dateTimestamp = (value: string) => {
  const parsed = Date.parse(normalizeDate(value))
  return Number.isNaN(parsed) ? 0 : parsed
}
const sortPostsByDateDesc = (posts: Post[]) => posts
  .map(post => ({ post, ts: dateTimestamp(post.createdAt) }))
  .sort((a, b) => b.ts - a.ts)
  .map(item => item.post)
const asPostType = (value: string): PostType => {
  const v = value.toLowerCase()
  if (v.includes('reply')) return 'reply'
  if (v.includes('quote')) return 'quote'
  if (v.includes('repost') || v.includes('retweet')) return 'repost'
  if (v === 'tweet' || v === 'post') return 'tweet'
  return 'unknown'
}
const typeFromText = (value: string): PostType => /^\s*RT\s+@[\w_]+/i.test(value) ? 'repost' : 'tweet'
const resolvedPostType = (typeValue: string, textValue: string): PostType => {
  const explicit = asPostType(typeValue)
  return explicit === 'unknown' ? typeFromText(textValue) : explicit
}
const parseParams = (input: string) => {
  const get = (keys: string[]) => keys.map(k => new RegExp(`['\"]?${k.replace(/[()]/g, '\\$&')}['\"]?\\s*:\\s*['\"]([^'\"]*)`, 'i').exec(input)?.[1]).find(Boolean)
  return {
    from: get(['Dates\\(From\\)']),
    to: get(['Dates\\(To\\)']),
    account: get(['Titter Account URLs', 'Twitter Account URLs']),
    query: get(['Search Query', 'SearchQuery', 'Search Keyword', 'Keyword', 'Keywords', 'Query'])
  }
}
const inferType = (rows: Row[], source: SourceKind): CollectionType => {
  const query = source === 'octoparse' ? text(rows[0] ?? {}, 'input_params') : ''
  const account = source === 'octoparse' ? parseParams(query).account : ''
  if (account) return 'account'
  const handleKey = source === 'octoparse' ? 'User_Handle' : source === 'twsearchexport' ? 'Handle' : source === 'twibot' ? 'handle' : source === 'twispo' ? '@' : source === 'xporter' ? '投稿者ユーザー名' : 'username'
  const handles = new Set(rows.map(r => source === 'xporter'
    ? handle(firstOf([r], xporterKeys.username) || '')
    : handle(text(r, handleKey))).filter(Boolean))
  return handles.size <= 1 ? 'account' : 'keyword'
}
const first = (rows: Row[], key: string) => rows.map(r => text(r, key)).find(Boolean)
const firstOf = (rows: Row[], keys: readonly string[]) => keys.map(key => first(rows, key)).find(Boolean)
const avatarKeys = [
  'Profile_Image_URL', 'Profile_Image', 'Avatar_URL', 'Avatar', 'User_Profile_Image_URL',
  'profile_image_url', 'profile_image', 'avatar_url',
  'author_profile_image_url', 'authorProfileImageUrl', 'Author_Profile_Image_URL',
  'author_profile_image', 'authorProfileImage', 'Author_Profile_Image',
  'Author Profile Image URL', 'Author Profile Image', 'Profile Image URL', 'Profile Image',
  '投稿者プロフィール画像URL', '投稿者プロフィール画像', '投稿者画像URL', 'プロフィール画像URL', 'プロフィール画像'
]
const xporterKeys = {
  id: ['ID', 'id', 'Post_ID', 'post_id', 'Tweet ID', 'Post ID'],
  text: ['本文', 'Text', 'text', 'Tweet_Text', 'tweet_text', 'TweetText', 'Tweet Text', 'Post Text'],
  date: ['日付', 'Date', 'date', 'Created_At', 'created_at', 'TweetCreateTime', 'Created At', 'Tweet Create Time'],
  postUrl: ['投稿URL', 'Post_URL', 'post_url', 'Tweet_URL', 'tweet_url', 'TweetURL', 'URL', 'url', 'Post URL', 'Tweet URL'],
  authorName: ['投稿者名', 'Author_Name', 'author_name', 'authorName', 'Display_Name', 'display_name', 'Name', 'name', 'Author Name', 'Display Name'],
  username: ['投稿者ユーザー名', 'Author_Username', 'author_username', 'authorUsername', 'Author Username'],
  language: ['言語', 'Language', 'language', 'Lang', 'lang'],
  type: ['種類', 'Type', 'type', 'Post_Type', 'post_type', 'Post Type'],
  links: ['リンク', 'Links', 'links', 'URLs', 'urls', 'Link URLs'],
  hashtags: ['ハッシュタグ', 'Hashtags', 'hashtags'],
  mediaUrl: ['メディアURL', 'Media_URL', 'media_url', 'MediaURL', 'mediaUrls', 'media_urls', 'Media URL', 'Media URLs'],
  mediaType: ['メディア種類', 'Media_Type', 'media_type', 'MediaType', 'Media Type'],
  mediaAltText: ['メディアの代替テキスト', 'Media_Alt_Text', 'media_alt_text', 'Media Alt Text']
} as const
const xporterField = (row: Row, field: keyof typeof xporterKeys) => firstOf([row], xporterKeys[field]) || ''
const xporterUserKeys = {
  id: ['id', 'user_id', 'User_ID', 'ID', 'ユーザーID', 'ユーザー ID'],
  username: ['username', 'Username', 'screen_name', 'handle', 'ユーザー名', 'アカウント名'],
  name: ['name', 'display_name', 'Display_Name', 'Name', '名前', '表示名'],
  bio: ['bio', 'description', 'Bio', 'Description', '自己紹介', 'プロフィール'],
  location: ['location', 'Location', '場所'],
  url: ['url', 'website', 'URL', 'ウェブサイト', 'Webサイト'],
  followers: ['followers_count', 'Followers_Count', 'FollowersCount', 'フォロワー数'],
  following: ['following_count', 'Following_Count', 'FollowingCount', 'フォロー数'],
  tweets: ['tweet_count', 'statuses_count', 'Tweet_Count', 'ツイート数', '投稿数'],
  listed: ['listed_count', 'Listed_Count', 'リスト登録数'],
  verified: ['verified', 'is_blue_verified', 'verified_type', '認証済み', '認証'],
  protected: ['protected', 'is_protected', 'protected_account', '非公開'],
  createdAt: ['created_at', 'Created_At', 'account_created_at', '作成日', 'アカウント作成日'],
  avatar: ['profile_image_url', 'profile_image_url_https', 'Profile_Image_URL', 'Profile_Image_URL_https', 'Profile Image URL', 'Profile Image', 'Avatar_URL', 'avatar_url', 'Avatar', 'ProfileImageURL', 'author_profile_image_url', 'authorProfileImageUrl', 'User_Profile_Image_URL', 'プロフィール画像URL'],
  profileUrl: ['profile_url', 'Profile_URL', 'プロフィールURL']
} as const
const xporterUserValue = (row: Row, field: keyof typeof xporterUserKeys) => firstOf([row], xporterUserKeys[field]) || ''
const userListRows = (rows: Row[]) => {
  const row = rows[0]
  if (!row || !xporterUserKeys.id.some(key => key in row) || !xporterUserKeys.username.some(key => key in row)) return false
  if (xporterKeys.text.some(key => key in row)) return false
  return true
}
const audienceTypeFromFilename = (filename: string, rows: Row[] = []): AudienceType | undefined => {
  const typeValue = firstOf(rows, ['list_type', 'audience_type', 'export_type', 'List_Type', 'リスト種類'])?.toLocaleLowerCase() || ''
  if (/verified/.test(typeValue)) return 'verified_followers'
  if (/following|フォロー中/.test(typeValue)) return 'following'
  if (/followers|フォロワー/.test(typeValue)) return 'followers'
  const lower = filename.toLocaleLowerCase()
  if (/verified[ _-]?followers?|認証済みフォロワー/.test(lower)) return 'verified_followers'
  if (/followers?|フォロワー/.test(lower)) return 'followers'
  if (/following|フォロー中|フォローリスト/.test(lower)) return 'following'
  return undefined
}
const audienceOwnerFrom = (rows: Row[], filename: string) => {
  const fromRows = firstOf(rows, ['target_username', 'account_username', 'requested_username', 'profile_username', 'Target Username', '対象ユーザー名', '対象アカウント'])
  if (fromRows) return handle(fromRows)
  const named = /(?:followers?|following|verified[ _-]?followers?)[_ -]+@?([a-zA-Z0-9_]{1,15}?)(?=_exported(?:[_ -]|\.|$)|_export(?:[_ -]|\.|$))/i.exec(filename)
    || /(?:followers?|following|verified[ _-]?followers?)[_ -]+@?([a-zA-Z0-9_]{1,15})/i.exec(filename)
    || /@([a-zA-Z0-9_]{1,15})[_ -]+(?:followers?|following)/i.exec(filename)
  return named?.[1] || ''
}
const booleanValue = (value: string) => /^(?:true|1|yes|verified|認証済み)$/i.test(value.trim())
const usernameKeys = ['User_Handle', 'Username', 'User_Name_ID', 'Screen_Name', 'screen_name', 'username', 'user_screen_name', 'user_name']
const authorNameKeys = ['User_Name', 'Name', 'Display_Name', 'display_name', 'name']
const followerKeys = ['Follower_Count', 'Followers_Count', 'Followers', 'followers_count', 'followers']
const followingKeys = ['Following_Count', 'Following', 'following_count', 'following']
type SourceKind = 'octoparse' | 'twexportly' | 'twsearchexport' | 'twibot' | 'twispo' | 'xporter'
const handle = (value: string) => value.trim().replace(/^@/, '')
const statusIdFromUrl = (value: string) => /\/status\/(\d+)/.exec(value)?.[1] ?? ''
const resolvedPostId = (value: string, postUrl = '', prefix = 'post') => id(value) || statusIdFromUrl(postUrl) || createId(prefix)
const mediaKind = (value: string) => /video|動画|mp4|mov|webm|m3u8/i.test(value) ? 'video' : 'image'
const mediaFrom = (urlValue: string, typeValue = '', altTextValue = ''): Media[] => {
  const typeFromValue = typeValue ? mediaKind(typeValue) : ''
  const altTexts = values(altTextValue)
  return mediaValues(urlValue).map((url, index) => ({ url, type: mediaTypeFromUrl(url) || typeFromValue || undefined, altText: altTexts[index] || undefined }))
}
const formatUrl = (row: Row) => {
  const original = text(row, 'Tweet_URL')
  if (!/x\.com\/\/status\//.test(original)) return original
  const account = text(row, 'Account_URL').replace(/\/$/, '').split('/').filter(Boolean).pop()
  return account ? `https://x.com/${account}/status/${id(text(row, 'Tweet_ID'))}` : original
}
const twSearchPostUrl = (row: Row) => {
  const original = text(row, 'TweetURL')
  if (original) return original
  const postId = id(text(row, 'ID'))
  const username = handle(text(row, 'Handle'))
  return postId && username ? `https://x.com/${username}/status/${postId}` : ''
}
function fromOctoparse(row: Row): Post {
  const postUrl = formatUrl(row)
  const postId = resolvedPostId(text(row, 'Tweet_ID'), postUrl)
  const tweetText = contentText(row, 'Tweet_Content')
  return {
    id: postId, text: tweetText, createdAt: normalizeDate(text(row, 'Posted_Time')),
    authorId: id(text(row, 'UserID')), authorName: text(row, 'User_Name'),
    username: text(row, 'User_Handle') || text(row, 'Account_URL').split('/').filter(Boolean).pop(),
    authorAvatarUrl: avatarKeys.map(key => text(row, key)).find(Boolean),
    replyCount: number(text(row, 'Replies_Count')), repostCount: number(text(row, 'Reposts_Count')),
    likeCount: number(text(row, 'Likes_Count')), viewCount: number(text(row, 'Views_Count')),
    quoteCount: number(text(row, 'Quote_Count')), sourceBookmarkCount: number(text(row, 'Bookmark_Count')),
    type: text(row, 'Is_Quote_Status').toLowerCase() === 'true' ? 'quote' : typeFromText(tweetText), postUrl, raw: row
  }
}
function fromTwExportly(row: Row): Post {
  const mediaUrls = mediaValues(text(row, 'media_urls'))
  const media: Media[] = mediaUrls.map(url => ({ url, type: text(row, 'media_type') || undefined }))
  const tweetText = contentText(row, 'text')
  const postUrl = text(row, 'tweet_url') || text(row, 'Tweet_URL') || text(row, 'url')
  return {
    id: resolvedPostId(text(row, 'tweet_id'), postUrl), text: tweetText, createdAt: normalizeDate(text(row, 'created_at')),
    authorName: authorNameKeys.map(key => text(row, key)).find(Boolean),
    username: usernameKeys.map(key => text(row, key)).find(Boolean),
    authorAvatarUrl: avatarKeys.map(key => text(row, key)).find(Boolean),
    language: text(row, 'language'), type: resolvedPostType(text(row, 'type'), tweetText), hashtags: values(text(row, 'hashtags')).map(v => v.replace(/^#/, '')),
    urls: values(text(row, 'urls')), media: media.length ? media : undefined, client: text(row, 'client'), postUrl: postUrl || undefined,
    replyCount: number(text(row, 'reply_count')), repostCount: number(text(row, 'retweet_count')),
    likeCount: number(text(row, 'favorite_count')), viewCount: number(text(row, 'view_count')),
    sourceBookmarkCount: number(text(row, 'bookmark_count')), raw: row
  }
}
function fromTwSearchExport(row: Row): Post {
  const imageMedia: Media[] = mediaValues(text(row, 'AllImageURL')).map(url => ({ url, type: 'image' }))
  const videoMedia: Media[] = mediaValues(text(row, 'VideoURL')).map(url => ({ url, type: 'video' }))
  const media = [...imageMedia, ...videoMedia]
  const tweetText = contentText(row, 'TweetText')
  return {
    id: resolvedPostId(text(row, 'ID'), twSearchPostUrl(row)), text: tweetText, createdAt: normalizeDate(text(row, 'TweetCreateTime')),
    authorName: text(row, 'Name'), username: handle(text(row, 'Handle')), authorAvatarUrl: text(row, 'AvatarURL'),
    postUrl: twSearchPostUrl(row), hashtags: values(text(row, 'Hashtags')).map(v => v.replace(/^#/, '')),
    urls: values(text(row, 'TweetURL')), media: media.length ? media : undefined, type: typeFromText(tweetText),
    replyCount: number(text(row, 'ReplyCount')), repostCount: number(text(row, 'RetweetCount')),
    likeCount: number(text(row, 'LikeCount')), viewCount: number(text(row, 'Views')),
    quoteCount: number(text(row, 'QuoteCount')), sourceBookmarkCount: number(text(row, 'BookmarkCount')),
    raw: row
  }
}
const mediaTypeFromUrl = (url: string) => /\.(m3u8|mov|mp4|webm)(?:[?#].*)?$/i.test(url) ? 'video' : /\.(avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(url) ? 'image' : ''
type JsonObject = Record<string, unknown>
const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value)
const jsonString = (value: unknown) => typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
const jsonNumber = (value: unknown) => typeof value === 'number' ? value : typeof value === 'string' ? number(value) : undefined
const jsonArray = (value: unknown): JsonObject[] => Array.isArray(value) ? value.filter(isObject) : isObject(value) ? [value] : []
const jsonObjectArray = (object: JsonObject, key: string) => jsonArray(object[key])
const xApiMetrics = (tweet: JsonObject) => isObject(tweet.public_metrics) ? tweet.public_metrics : {}
const xApiEntities = (tweet: JsonObject) => isObject(tweet.entities) ? tweet.entities : {}
const xApiMediaFromObject = (media: JsonObject): Media | undefined => {
  const variants = jsonArray(media.variants)
  const videoVariant = variants
    .map(variant => ({ url: jsonString(variant.url), bitrate: jsonNumber(variant.bitrate) ?? 0, contentType: jsonString(variant.content_type) }))
    .filter(variant => variant.url && /mp4|video/i.test(variant.contentType || variant.url))
    .sort((a, b) => b.bitrate - a.bitrate)[0]
  const url = cleanMediaUrl(videoVariant?.url || jsonString(media.url) || jsonString(media.preview_image_url))
  if (!url) return undefined
  const explicitType = jsonString(media.type)
  const type = videoVariant ? 'video' : explicitType === 'photo' ? 'image' : explicitType || mediaTypeFromUrl(url) || undefined
  const altText = jsonString(media.alt_text) || jsonString(media.altText) || undefined
  return { url, type, ...(altText ? { altText } : {}) }
}
const xApiUserMaps = (root: JsonObject): Map<string, JsonObject> => {
  const includes = isObject(root.includes) ? root.includes : {}
  const users = jsonObjectArray(includes, 'users')
  return new Map(users.map((user): [string, JsonObject] => [jsonString(user.id), user]).filter(([key]) => key))
}
const xApiTweetMaps = (root: JsonObject): Map<string, JsonObject> => {
  const includes = isObject(root.includes) ? root.includes : {}
  const tweets = [...jsonArray(root.data), ...jsonObjectArray(root, 'tweets'), ...jsonObjectArray(root, 'statuses'), ...jsonObjectArray(includes, 'tweets')]
  return new Map(tweets.map((tweet): [string, JsonObject] => [jsonString(tweet.id), tweet]).filter(([key]) => key))
}
const xApiMediaMaps = (root: JsonObject): Map<string, JsonObject> => {
  const includes = isObject(root.includes) ? root.includes : {}
  const media = jsonObjectArray(includes, 'media')
  return new Map(media.map((item): [string, JsonObject] => [jsonString(item.media_key), item]).filter(([key]) => key))
}
const xApiReferenced = (tweet: JsonObject, type: string) => jsonArray(tweet.referenced_tweets).find(item => jsonString(item.type) === type)
const xApiPostType = (tweet: JsonObject): PostType => {
  if (xApiReferenced(tweet, 'retweeted')) return 'repost'
  if (xApiReferenced(tweet, 'replied_to')) return 'reply'
  if (xApiReferenced(tweet, 'quoted')) return 'quote'
  return 'tweet'
}
const xApiMedia = (tweet: JsonObject, mediaByKey: Map<string, JsonObject>) => {
  const attachments = isObject(tweet.attachments) ? tweet.attachments : {}
  const keys = Array.isArray(attachments.media_keys) ? attachments.media_keys.map(jsonString).filter(Boolean) : []
  const media = keys.map(key => mediaByKey.get(key)).filter(isObject).map(xApiMediaFromObject).filter(Boolean) as Media[]
  return media
}
const xApiUrls = (tweet: JsonObject) => {
  const entities = xApiEntities(tweet)
  return jsonObjectArray(entities, 'urls').map(url => jsonString(url.unwound_url) || jsonString(url.expanded_url) || jsonString(url.url)).filter(Boolean)
}
const xApiHashtags = (tweet: JsonObject) => {
  const entities = xApiEntities(tweet)
  return jsonObjectArray(entities, 'hashtags').map(tag => jsonString(tag.tag).replace(/^#/, '')).filter(Boolean)
}
const xApiEmbeddedPost = (tweet: JsonObject | undefined, usersById: Map<string, JsonObject>, mediaByKey: Map<string, JsonObject>): EmbeddedPost | undefined => {
  if (!tweet) return undefined
  const author = usersById.get(jsonString(tweet.author_id))
  const username = author ? handle(jsonString(author.username)) : ''
  const postId = jsonString(tweet.id)
  const media = xApiMedia(tweet, mediaByKey)
  const metrics = xApiMetrics(tweet)
  return {
    id: postId || createId('embedded'),
    text: jsonString(tweet.text),
    createdAt: normalizeDate(jsonString(tweet.created_at)),
    authorName: author ? jsonString(author.name) : '',
    username,
    authorAvatarUrl: author ? jsonString(author.profile_image_url) : undefined,
    postUrl: postId && username ? `https://x.com/${username}/status/${postId}` : '',
    type: xApiPostType(tweet),
    replyCount: jsonNumber(metrics.reply_count),
    repostCount: jsonNumber(metrics.retweet_count),
    likeCount: jsonNumber(metrics.like_count),
    viewCount: jsonNumber(metrics.impression_count),
    quoteCount: jsonNumber(metrics.quote_count),
    sourceBookmarkCount: jsonNumber(metrics.bookmark_count),
    media: media.length ? media : undefined,
    urls: xApiUrls(tweet)
  }
}
const xApiPost = (tweet: JsonObject, usersById: Map<string, JsonObject>, tweetsById: Map<string, JsonObject>, mediaByKey: Map<string, JsonObject>): Post => {
  const postId = jsonString(tweet.id)
  const author = usersById.get(jsonString(tweet.author_id))
  const username = author ? handle(jsonString(author.username)) : ''
  const media = xApiMedia(tweet, mediaByKey)
  const metrics = xApiMetrics(tweet)
  const repliedRef = xApiReferenced(tweet, 'replied_to')
  const quotedRef = xApiReferenced(tweet, 'quoted')
  const retweetedRef = xApiReferenced(tweet, 'retweeted')
  const repliedTweet = repliedRef ? tweetsById.get(jsonString(repliedRef.id)) : undefined
  const quotedTweet = quotedRef ? tweetsById.get(jsonString(quotedRef.id)) : undefined
  const retweetedTweet = retweetedRef ? tweetsById.get(jsonString(retweetedRef.id)) : undefined
  const retweetedAuthor = retweetedTweet ? usersById.get(jsonString(retweetedTweet.author_id)) : undefined
  const raw = Object.fromEntries(Object.entries(tweet).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))
  if (retweetedTweet) {
    const rtMetrics = xApiMetrics(retweetedTweet)
    raw.retweetedTweet = JSON.stringify({
      id: jsonString(retweetedTweet.id),
      rawContent: jsonString(retweetedTweet.text),
      date: normalizeDate(jsonString(retweetedTweet.created_at)),
      replyCount: jsonNumber(rtMetrics.reply_count),
      retweetCount: jsonNumber(rtMetrics.retweet_count),
      likeCount: jsonNumber(rtMetrics.like_count),
      viewCount: jsonNumber(rtMetrics.impression_count),
      quoteCount: jsonNumber(rtMetrics.quote_count),
      user: retweetedAuthor ? {
        displayname: jsonString(retweetedAuthor.name),
        username: handle(jsonString(retweetedAuthor.username)),
        profileImageUrl: jsonString(retweetedAuthor.profile_image_url)
      } : {}
    })
  }
  return {
    id: postId || createId('post'),
    text: jsonString(tweet.text),
    createdAt: normalizeDate(jsonString(tweet.created_at)),
    authorId: jsonString(tweet.author_id),
    authorName: author ? jsonString(author.name) : '',
    username,
    authorAvatarUrl: author ? jsonString(author.profile_image_url) : '',
    postUrl: postId && username ? `https://x.com/${username}/status/${postId}` : '',
    language: jsonString(tweet.lang),
    type: xApiPostType(tweet),
    media: media.length ? media : undefined,
    hashtags: xApiHashtags(tweet),
    urls: xApiUrls(tweet),
    replyCount: jsonNumber(metrics.reply_count),
    repostCount: jsonNumber(metrics.retweet_count),
    likeCount: jsonNumber(metrics.like_count),
    viewCount: jsonNumber(metrics.impression_count),
    quoteCount: jsonNumber(metrics.quote_count),
    sourceBookmarkCount: jsonNumber(metrics.bookmark_count),
    conversationId: jsonString(tweet.conversation_id) || undefined,
    replyToPostId: repliedRef ? jsonString(repliedRef.id) : undefined,
    repliedPost: xApiEmbeddedPost(repliedTweet, usersById, mediaByKey),
    quotedPost: xApiEmbeddedPost(quotedTweet, usersById, mediaByKey),
    repostedPost: xApiEmbeddedPost(retweetedTweet, usersById, mediaByKey),
    raw
  }
}
const twscrapeMedia = (tweet: JsonObject): Media[] => {
  const media = isObject(tweet.media) ? tweet.media : {}
  return ['photos', 'videos', 'animated'].flatMap((key) => jsonArray(media[key]).flatMap((item) => {
    const videoVariant = jsonArray(item.variants)
      .map(variant => ({
        url: jsonString(variant.url),
        bitrate: jsonNumber(variant.bitrate) ?? 0,
        contentType: jsonString(variant.contentType) || jsonString(variant.content_type)
      }))
      .filter(variant => variant.url && /mp4|video/i.test(variant.contentType || variant.url))
      .sort((a, b) => b.bitrate - a.bitrate)[0]
    const url = videoVariant?.url || jsonString(item.videoUrl) || jsonString(item.video_url) || jsonString(item.url) || jsonString(item.previewUrl) || jsonString(item.preview_url)
    if (!url) return []
    const type = key === 'photos' ? 'image' : key === 'animated' ? 'gif' : 'video'
    const posterUrl = jsonString(item.thumbnailUrl) || jsonString(item.thumbnail_url) || undefined
    const altText = jsonString(item.altText) || jsonString(item.alt_text) || undefined
    return [{ url: cleanMediaUrl(url), type, ...(posterUrl ? { posterUrl: cleanMediaUrl(posterUrl) } : {}), ...(altText ? { altText } : {}) }]
  }))
}
const twscrapeEmbeddedPost = (tweet: JsonObject | undefined): EmbeddedPost | undefined => {
  if (!tweet) return undefined
  const user = isObject(tweet.user) ? tweet.user : {}
  const media = twscrapeMedia(tweet)
  const username = handle(jsonString(user.username))
  const id = jsonString(tweet.id_str) || jsonString(tweet.id)
  return {
    id,
    text: jsonString(tweet.rawContent),
    createdAt: normalizeDate(jsonString(tweet.date)),
    authorName: jsonString(user.displayname),
    username,
    authorAvatarUrl: jsonString(user.profileImageUrl) || undefined,
    postUrl: jsonString(tweet.url) || (id && username ? `https://x.com/${username}/status/${id}` : ''),
    type: tweet.isQuoteStatus === true ? 'quote' : jsonString(tweet.inReplyToTweetId) ? 'reply' : 'tweet',
    replyCount: jsonNumber(tweet.replyCount),
    repostCount: jsonNumber(tweet.retweetCount),
    likeCount: jsonNumber(tweet.likeCount),
    viewCount: jsonNumber(tweet.viewCount),
    quoteCount: jsonNumber(tweet.quoteCount),
    sourceBookmarkCount: jsonNumber(tweet.bookmarkedCount),
    media: media.length ? media : undefined,
    urls: jsonArray(tweet.links).map(link => jsonString(link.expandedUrl) || jsonString(link.url)).filter(Boolean),
    quotedPost: twscrapeEmbeddedPost(isObject(tweet.quotedTweet) ? tweet.quotedTweet : undefined)
  }
}
const twscrapePost = (tweet: JsonObject, tweetsById: Map<string, JsonObject>): Post => {
  const user = isObject(tweet.user) ? tweet.user : {}
  const media = twscrapeMedia(tweet)
  const username = handle(jsonString(user.username))
  const postId = jsonString(tweet.id_str) || jsonString(tweet.id)
  const rawQuoted = isObject(tweet.quotedTweet) ? tweet.quotedTweet : undefined
  const rawRetweeted = isObject(tweet.retweetedTweet) ? tweet.retweetedTweet : undefined
  const hasRetweetedPost = !!rawRetweeted || !!jsonString(tweet.retweetedTweetId) || !!jsonString(tweet.retweetedTweetIdStr)
  const raw = Object.fromEntries(Object.entries(tweet).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))
  return {
    id: postId || createId('post'),
    text: jsonString(tweet.rawContent),
    createdAt: normalizeDate(jsonString(tweet.date)),
    authorId: jsonString(user.id_str) || jsonString(user.id),
    authorName: jsonString(user.displayname),
    username,
    authorAvatarUrl: jsonString(user.profileImageUrl),
    postUrl: jsonString(tweet.url) || (postId && username ? `https://x.com/${username}/status/${postId}` : ''),
    language: jsonString(tweet.lang),
    type: hasRetweetedPost ? 'repost' : rawQuoted || tweet.isQuoteStatus === true ? 'quote' : jsonString(tweet.inReplyToTweetId) ? 'reply' : typeFromText(jsonString(tweet.rawContent)),
    media: media.length ? media : undefined,
    hashtags: Array.isArray(tweet.hashtags) ? tweet.hashtags.map(jsonString).filter(Boolean) : [],
    urls: jsonArray(tweet.links).map(link => jsonString(link.expandedUrl) || jsonString(link.url)).filter(Boolean),
    replyCount: jsonNumber(tweet.replyCount),
    repostCount: jsonNumber(tweet.retweetCount),
    likeCount: jsonNumber(tweet.likeCount),
    viewCount: jsonNumber(tweet.viewCount),
    quoteCount: jsonNumber(tweet.quoteCount),
    sourceBookmarkCount: jsonNumber(tweet.bookmarkedCount),
    conversationId: jsonString(tweet.conversationIdStr) || jsonString(tweet.conversationId),
    replyToPostId: jsonString(tweet.inReplyToTweetId) || undefined,
    replyToUsername: isObject(tweet.inReplyToUser) ? jsonString(tweet.inReplyToUser.username) : undefined,
    repliedPost: twscrapeEmbeddedPost(isObject(tweet.replyParent) ? tweet.replyParent : tweetsById.get(jsonString(tweet.inReplyToTweetId))),
    quotedPost: twscrapeEmbeddedPost(rawQuoted),
    repostedPost: twscrapeEmbeddedPost(rawRetweeted),
    raw
  }
}
const buildTwscrapeCollection = (tweets: JsonObject[], filename: string): ImportResult => {
  const tweetsById = new Map<string, JsonObject>(tweets.map((tweet): [string, JsonObject] => [jsonString(tweet.id_str) || jsonString(tweet.id), tweet]).filter(([id]) => !!id))
  const posts = tweets.map(tweet => twscrapePost(tweet, tweetsById)).filter(post => post.id && (post.text || post.media?.length))
  if (!posts.length) throw new Error('twscrape JSONLから投稿を見つけられませんでした。')
  const unique = new Map<string, Post>()
  posts.forEach(post => {
    const key = dedupeKey(post)
    const existing = unique.get(key)
    unique.set(key, existing ? mergeDuplicatePost(existing, post) : post)
  })
  const sortedPosts = sortPostsByDateDesc([...unique.values()])
  const firstPost = sortedPosts[0]
  const firstTweet = tweets.find(tweet => (jsonString(tweet.id_str) || jsonString(tweet.id)) === firstPost.id) || tweets[0]
  const user = isObject(firstTweet.user) ? firstTweet.user : {}
  const username = handle(jsonString(user.username))
  const displayName = jsonString(user.displayname)
  const descriptionLinks = jsonArray(user.descriptionLinks)
  let bio = jsonString(user.rawDescription)
  for (const link of descriptionLinks) {
    const tco = jsonString(link.tcourl)
    const expanded = jsonString(link.url)
    if (tco && expanded) bio = bio.replaceAll(tco, expanded)
  }
  const website = (isObject(user.link) ? jsonString(user.link.url) : '')
    || jsonString(user.website)
    || (descriptionLinks.length ? jsonString(descriptionLinks[0].url) : '')
  const accountProfile: Profile = {
    displayName,
    username,
    avatarUrl: jsonString(user.profileImageUrl),
    headerImageUrl: jsonString(user.profileBannerUrl),
    bio,
    location: jsonString(user.location),
    website,
    joinedAt: normalizeDate(jsonString(user.created)),
    followersCount: jsonNumber(user.followersCount),
    followingCount: jsonNumber(user.friendsCount)
  }
  return {
    collection: {
      id: createId('collection'), type: 'account', title: displayName || (username ? `@${username}` : 'twscrape'),
      query: username || displayName || 'twscrape', posts: sortedPosts, accountProfile,
      sourceName: filename, sourceFormat: 'JSON', importedAt: new Date().toISOString()
    },
    source: 'twscrape JSONL',
    warnings: []
  }
}
const buildXApiCollection = (json: unknown, filename: string): ImportResult => {
  const root: JsonObject = Array.isArray(json) ? { data: json } : isObject(json) ? json : {}
  const tweets = jsonArray(root.data).length ? jsonArray(root.data) : jsonObjectArray(root, 'tweets').length ? jsonObjectArray(root, 'tweets') : jsonObjectArray(root, 'statuses')
  if (!tweets.length) throw new Error('X APIのJSONからツイートを見つけられませんでした。')
  const usersById = xApiUserMaps(root)
  const tweetsById = xApiTweetMaps(root)
  const mediaByKey = xApiMediaMaps(root)
  const posts = sortPostsByDateDesc(tweets.map(tweet => xApiPost(tweet, usersById, tweetsById, mediaByKey)).filter(post => post.id && post.text))
  if (!posts.length) throw new Error('有効なツイートを読み込めませんでした。')
  const usernames = new Set(posts.map(post => handle(post.username || '')).filter(Boolean))
  const normalizedTags = (post: Post) => new Set((post.hashtags || []).map(tag => tag.trim().replace(/^#/, '').toLocaleLowerCase()).filter(Boolean))
  const commonHashtag = posts.length > 1
    ? [...normalizedTags(posts[0])].find(tag => posts.every(post => normalizedTags(post).has(tag))) || ''
    : ''
  const type: CollectionType = commonHashtag || usernames.size > 1 ? 'keyword' : 'account'
  const firstPost = posts[0]
  const firstUser = usersById.get(firstPost.authorId || '')
  const profile: Profile | undefined = type === 'account' ? {
    displayName: firstUser ? jsonString(firstUser.name) : firstPost.authorName,
    username: firstPost.username,
    avatarUrl: firstUser ? jsonString(firstUser.profile_image_url) : firstPost.authorAvatarUrl,
    bio: firstUser ? jsonString(firstUser.description) : '',
    location: firstUser ? jsonString(firstUser.location) : '',
    website: firstUser ? jsonString(firstUser.url) : '',
    joinedAt: firstUser ? normalizeDate(jsonString(firstUser.created_at)) : '',
    followersCount: firstUser && isObject(firstUser.public_metrics) ? jsonNumber(firstUser.public_metrics.followers_count) : undefined,
    followingCount: firstUser && isObject(firstUser.public_metrics) ? jsonNumber(firstUser.public_metrics.following_count) : undefined
  } : undefined
  const title = commonHashtag ? `#${commonHashtag}` : type === 'account' ? (profile?.displayName || (firstPost.username ? `@${firstPost.username}` : 'X API')) : 'X API'
  return {
    collection: {
      id: createId('collection'), type, title, query: commonHashtag ? `#${commonHashtag}` : firstPost.username || title, posts, accountProfile: profile,
      sourceName: filename, sourceFormat: 'JSON', importedAt: new Date().toISOString()
    },
    source: 'X API JSON',
    warnings: []
  }
}
function fromTwiBot(row: Row): Post {
  const mediaUrls = mediaValues(text(row, 'allMediaURL'))
  const videoUrls = mediaValues(text(row, 'videoURL'))
  const tweetText = contentText(row, 'tweetText')
  const media: Media[] = [
    ...mediaUrls.map(url => ({ url, type: mediaTypeFromUrl(url) })),
    ...videoUrls.map(url => ({ url, type: 'video' }))
  ]
  return {
    id: resolvedPostId(text(row, 'id'), text(row, 'tweetURL')), text: tweetText, createdAt: normalizeDate(text(row, 'createdAt')),
    authorName: text(row, 'tweetAuthor'), username: handle(text(row, 'handle')), postUrl: text(row, 'tweetURL'),
    type: resolvedPostType(text(row, 'type'), tweetText), hashtags: values(text(row, 'hashtags')).map(v => v.replace(/^#/, '')),
    replyCount: number(text(row, 'replyCount')), repostCount: number(text(row, 'retweetCount')),
    likeCount: number(text(row, 'likeCount')), viewCount: number(text(row, 'views')),
    quoteCount: number(text(row, 'quoteCount')), sourceBookmarkCount: number(text(row, 'bookmarkCount')),
    media: media.length ? media : undefined, raw: row
  }
}
function fromTwispo(row: Row): Post {
  const postUrl = text(row, 'URL')
  const tweetText = contentText(row, 'テキスト')
  return {
    id: resolvedPostId('', postUrl, 'post'),
    text: tweetText, createdAt: normalizeDate(text(row, '投稿日時')),
    authorName: text(row, '名前'), username: handle(text(row, '@')), postUrl,
    client: text(row, '投稿アプリ'), type: typeFromText(tweetText),
    replyCount: number(text(row, 'リプライ数')), repostCount: number(text(row, 'RT数')),
    likeCount: number(text(row, 'いいね数')), viewCount: number(text(row, 'imp')),
    quoteCount: number(text(row, '引用数')), raw: row
  }
}
const xporterEmbeddedPost = (row: Row, prefix: string): EmbeddedPost | undefined => {
  const postId = id(text(row, `${prefix}: ID`))
  const tweetText = contentText(row, `${prefix}: 本文`)
  const postUrl = text(row, `${prefix}: 投稿URL`)
  if (!postId && !tweetText && !postUrl) return undefined
  const media = mediaFrom(text(row, `${prefix}: メディアURL`), text(row, `${prefix}: メディア種類`), text(row, `${prefix}: メディアの代替テキスト`))
  const quotedPost = prefix === '返信先の投稿' ? xporterEmbeddedPost(row, '返信先投稿内の引用') : undefined
  return {
    id: resolvedPostId(postId, postUrl, 'embedded'), text: tweetText, createdAt: normalizeDate(text(row, `${prefix}: 日付`)),
    authorName: text(row, `${prefix}: 投稿者名`), username: handle(text(row, `${prefix}: 投稿者ユーザー名`)),
    postUrl, type: resolvedPostType(text(row, `${prefix}: 種類`), tweetText),
    replyCount: number(text(row, `${prefix}: 返信数`)), repostCount: number(text(row, `${prefix}: リポスト数`)),
    likeCount: number(text(row, `${prefix}: いいね数`)), viewCount: number(text(row, `${prefix}: 表示回数`)),
    quoteCount: number(text(row, `${prefix}: 引用数`)), sourceBookmarkCount: number(text(row, `${prefix}: ブックマーク数`)),
    media: media.length ? media : undefined, quotedPost
  }
}
function fromXPorter(row: Row): Post {
  // Xporterの英語・日本語ローカライズ列を優先して解決する。
  const localizedText = xporterField(row, 'text')
  const localizedUrl = xporterField(row, 'postUrl')
  const localizedUsername = xporterField(row, 'username')
  const legacyJapaneseColumns = ['ID', '本文', '投稿URL', '種類', '投稿者ユーザー名'].every(key => key in row)
  if ((localizedText || localizedUrl || localizedUsername) && !legacyJapaneseColumns) {
    const media = mediaFrom(xporterField(row, 'mediaUrl'), xporterField(row, 'mediaType'), xporterField(row, 'mediaAltText'))
    const authorAvatarUrl = avatarKeys.map(key => text(row, key)).find(Boolean)
    return {
      id: resolvedPostId(xporterField(row, 'id'), localizedUrl),
      text: localizedText,
      createdAt: normalizeDate(xporterField(row, 'date')),
      postUrl: localizedUrl,
      language: xporterField(row, 'language'),
      type: resolvedPostType(xporterField(row, 'type'), localizedText),
      authorName: xporterField(row, 'authorName'),
      username: handle(localizedUsername),
      authorAvatarUrl,
      hashtags: values(xporterField(row, 'hashtags')).map(value => value.replace(/^[#＃]/, '')),
      urls: values(xporterField(row, 'links')),
      media: media.length ? media : undefined,
      client: text(row, 'source') || text(row, 'Source') || text(row, 'client'),
      authorId: text(row, 'author_id') || text(row, 'Author ID'),
      replyCount: number(text(row, 'reply_count') || text(row, 'Reply_Count') || text(row, '返信数')),
      repostCount: number(text(row, 'repost_count') || text(row, 'Repost_Count') || text(row, 'retweet_count') || text(row, 'Retweet Count') || text(row, 'リポスト数')),
      likeCount: number(text(row, 'like_count') || text(row, 'Like_Count') || text(row, 'favorite_count') || text(row, 'Favorite Count') || text(row, 'いいね数')),
      viewCount: number(text(row, 'view_count') || text(row, 'View_Count') || text(row, 'Views') || text(row, '表示回数')),
      quoteCount: number(text(row, 'quote_count') || text(row, 'Quote_Count') || text(row, 'Quote Count') || text(row, '引用数')),
      sourceBookmarkCount: number(text(row, 'bookmark_count') || text(row, 'Bookmark_Count') || text(row, 'Bookmark Count') || text(row, 'ブックマーク数')),
      article: (() => {
        const title = text(row, 'article_title') || text(row, 'Article Title')
        const url = text(row, 'article_url') || text(row, 'Article URL')
        const body = text(row, 'article_text') || text(row, 'Article Text')
        return title || url || body ? { title, url, body } : undefined
      })(),
      raw: row
    }
  }
  const postUrl = text(row, '投稿URL')
  const tweetText = contentText(row, '本文')
  const media = mediaFrom(text(row, 'メディアURL'), text(row, 'メディア種類'))
  const articleTitle = text(row, '記事タイトル')
  const articleUrl = text(row, '記事URL')
  const articleBody = contentText(row, '記事本文')
  const article = articleTitle || articleUrl || articleBody ? { title: articleTitle, url: articleUrl, body: articleBody } : undefined
  const repliedPost = xporterEmbeddedPost(row, '返信先の投稿')
  const quotedPost = xporterEmbeddedPost(row, '引用された投稿')
  const replyToPostId = id(text(row, '返信先の投稿 ID'))
  const replyToUsername = handle(text(row, '返信先ユーザー名'))
  return {
    id: resolvedPostId(text(row, 'ID'), postUrl),
    text: tweetText, createdAt: normalizeDate(text(row, '日付')), postUrl,
    language: text(row, '言語'), type: quotedPost ? 'quote' : resolvedPostType(text(row, '種類'), tweetText),
    authorName: text(row, '投稿者名'), username: handle(text(row, '投稿者ユーザー名')),
    authorAvatarUrl: avatarKeys.map(key => text(row, key)).find(Boolean),
    urls: values(text(row, 'リンク')), media: media.length ? media : undefined, article,
    replyCount: number(text(row, '返信数')), repostCount: number(text(row, 'リポスト数')),
    likeCount: number(text(row, 'いいね数')), viewCount: number(text(row, '表示回数')),
    quoteCount: number(text(row, '引用数')), sourceBookmarkCount: number(text(row, 'ブックマーク数')),
    conversationId: text(row, '会話 ID'),
    quotedPost, repliedPost, replyToPostId, replyToUsername, raw: row
  }
}
const dedupeKey = (post: Post) => {
  if (post.id) return `id:${post.id}`
  if (post.postUrl) return `url:${post.postUrl}`
  return `content:${post.createdAt}|${post.username ?? ''}|${post.text}`.toLowerCase()
}
const compactPost = (post: Post) => Object.fromEntries(Object.entries(post).filter(([, value]) => value !== undefined && value !== '')) as Post
const mergeDuplicatePost = (existing: Post, incoming: Post): Post => ({
  ...compactPost(incoming),
  ...compactPost(existing),
  media: existing.media?.length ? existing.media : incoming.media,
  quotedPost: existing.quotedPost ?? incoming.quotedPost,
  repliedPost: existing.repliedPost ?? incoming.repliedPost,
  replyToPostId: existing.replyToPostId ?? incoming.replyToPostId,
  replyToUsername: existing.replyToUsername ?? incoming.replyToUsername,
  hashtags: existing.hashtags?.length ? existing.hashtags : incoming.hashtags,
  urls: existing.urls?.length ? existing.urls : incoming.urls,
  raw: { ...incoming.raw, ...existing.raw }
})
const buildXporterUserCollection = (rows: Row[], format: 'CSV' | 'XML' | 'JSON', filename: string): ImportResult => {
  const audienceType = audienceTypeFromFilename(filename, rows)
  const audienceOwner = audienceOwnerFrom(rows, filename)
  const unique = new Map<string, AudienceUser>()
  rows.forEach(row => {
    const username = handle(xporterUserValue(row, 'username'))
    if (!username) return
    const idValue = xporterUserValue(row, 'id') || username
    const user: AudienceUser = {
      id: idValue,
      username,
      name: xporterUserValue(row, 'name') || username,
      bio: xporterUserValue(row, 'bio'),
      location: xporterUserValue(row, 'location'),
      url: xporterUserValue(row, 'url'),
      followersCount: number(xporterUserValue(row, 'followers')),
      followingCount: number(xporterUserValue(row, 'following')),
      tweetCount: number(xporterUserValue(row, 'tweets')),
      listedCount: number(xporterUserValue(row, 'listed')),
      verified: booleanValue(xporterUserValue(row, 'verified')),
      protected: booleanValue(xporterUserValue(row, 'protected')),
      createdAt: normalizeDate(xporterUserValue(row, 'createdAt')),
      profileImageUrl: xporterUserValue(row, 'avatar'),
      profileUrl: xporterUserValue(row, 'profileUrl') || `https://x.com/${username}`
    }
    const key = user.id || username.toLocaleLowerCase()
    unique.set(key, { ...(unique.get(key) || {} as AudienceUser), ...Object.fromEntries(Object.entries(user).filter(([, value]) => value !== undefined && value !== '')) } as AudienceUser)
  })
  const people = [...unique.values()]
  if (!people.length) throw new Error('ユーザー一覧の有効なデータが見つかりませんでした。')
  const listLabel = audienceType === 'following' ? 'フォロー中' : audienceType === 'verified_followers' ? '認証済みフォロワー' : 'フォロワー'
  const title = audienceOwner ? `@${audienceOwner} ${listLabel}` : listLabel
  const collection: Collection = {
    id: createId('collection'), type: 'account', dataKind: 'audience', audienceType, audienceOwner,
    title, query: audienceOwner, posts: [], people,
    accountProfile: audienceOwner ? { username: audienceOwner, displayName: `@${audienceOwner}` } : undefined,
    sourceName: filename, sourceFormat: format, importedAt: new Date().toISOString()
  }
  return { collection, source: 'XPorter user list', warnings: [] }
}
function buildCollection(rows: Row[], format: 'CSV' | 'XML' | 'JSON', filename: string, meta: { query?: string } = {}): ImportResult {
  if (!rows.length) throw new Error('ツイートデータが見つかりませんでした。')
  if (userListRows(rows)) return buildXporterUserCollection(rows, format, filename)
  const octoparse = ['Tweet_ID', 'Tweet_Content', 'Posted_Time'].every(key => key in rows[0])
  const twexportly = ['tweet_id', 'text', 'created_at'].every(key => key in rows[0])
  const twsearchexport = ['ID', 'Name', 'Handle', 'TweetText', 'TweetCreateTime'].every(key => key in rows[0])
  const twibot = ['id', 'tweetText', 'tweetURL', 'type', 'tweetAuthor', 'handle', 'createdAt'].every(key => key in rows[0])
  const twispo = ['投稿日時', 'テキスト', 'URL', 'imp', '@', '名前'].every(key => key in rows[0])
  const xporter = xporterKeys.id.some(key => key in rows[0])
    && xporterKeys.text.some(key => key in rows[0])
    && (xporterKeys.username.some(key => key in rows[0]) || xporterKeys.postUrl.some(key => key in rows[0]))
  if (!octoparse && !twexportly && !twsearchexport && !twibot && !twispo && !xporter) throw new Error('対応する取得形式を判定できませんでした。')
  const source: SourceKind = octoparse ? 'octoparse' : twsearchexport ? 'twsearchexport' : twibot ? 'twibot' : twispo ? 'twispo' : xporter ? 'xporter' : 'twexportly'
  const warnings: string[] = []
  const map = source === 'octoparse' ? fromOctoparse : source === 'twsearchexport' ? fromTwSearchExport : source === 'twibot' ? fromTwiBot : source === 'twispo' ? fromTwispo : source === 'xporter' ? fromXPorter : fromTwExportly
  const unique = new Map<string, Post>()
  rows.forEach((row, i) => {
    try { const post = map(row); if (!post.id || !post.text) { warnings.push(`${i + 1}行目: IDまたは本文がありません`); return }; const key = dedupeKey(post); const existing = unique.get(key); unique.set(key, existing ? mergeDuplicatePost(existing, post) : post) }
    catch { warnings.push(`${i + 1}行目を解析できませんでした`) }
  })
  const posts = sortPostsByDateDesc([...unique.values()])
  const hashtagValues = (post: Post) => {
    const structured = post.hashtags || []
    const inline = [...post.text.matchAll(/[#\uFF03]([^\s#\uFF03]+)/g)].map(match => match[1])
    return new Set([...structured, ...inline].map(value => value.trim().replace(/^#/, '').replace(/[.,!?。、，！？\]}）】」』]+$/, '').toLocaleLowerCase()).filter(Boolean))
  }
  const commonHashtag = posts.length > 1
    ? [...hashtagValues(posts[0])].find(tag => posts.every(post => hashtagValues(post).has(tag))) || ''
    : ''
  if (!posts.length) throw new Error('有効なツイートを読み込めませんでした。')
  const params: { from?: string; to?: string; account?: string; query?: string } = source === 'octoparse' ? parseParams(text(rows[0], 'input_params')) : {}
  const searchQuery = meta.query || params.query || firstOf(rows, [
    'Search_Query', 'SearchQuery', 'search_query', 'searchQuery', 'Search Query', 'Search query',
    'Search Keyword', 'Search keyword', 'Search Term', 'Search term', 'Keyword', 'keyword',
    'Keywords', 'keywords', 'Query', 'query', '検索キーワード', '検索語', '検索クエリ', '検索ワード', 'キーワード'
  ])
  const hashtagQuery = firstOf(rows, [
    'Hashtag_Query', 'HashtagQuery', 'Search_Hashtag', 'Search Hashtag', 'Hashtag Search',
    'Hashtag', 'ハッシュタグ検索', '検索ハッシュタグ'
  ])
  const searchType = firstOf(rows, ['Search_Type', 'SearchType', 'Query_Type', 'Query Type', '検索タイプ']) || ''
  const detectedQuery = searchQuery || hashtagQuery || (commonHashtag ? `#${commonHashtag}` : '')
  const isHashtagQuery = Boolean(commonHashtag || hashtagQuery || /hashtag|ハッシュタグ/i.test(searchType) || /^(?:#|hashtag[:：\s]|ハッシュタグ[:：\s])/i.test(detectedQuery || ''))
  // 検索結果とハッシュタグは同じキーワード検索として扱う。
  // 全投稿に共通するハッシュタグがある場合は、そのタグをコレクション名にする。
  const type = isHashtagQuery || detectedQuery
    ? 'keyword'
    : params.account
      ? 'account'
      : inferType(rows, source)
  const username = source === 'octoparse'
    ? handle(first(rows, 'User_Handle') || params.account?.split('/').filter(Boolean).pop() || '')
    : source === 'twsearchexport'
      ? handle(first(rows, 'Handle') || '')
      : source === 'twibot'
        ? handle(first(rows, 'handle') || '')
        : source === 'twispo'
          ? handle(first(rows, '@') || '')
          : source === 'xporter'
            ? handle(firstOf(rows, xporterKeys.username) || '')
            : handle(firstOf(rows, usernameKeys) || '')
  const profile: Profile | undefined = source === 'octoparse' ? {
    displayName: first(rows, 'User_Name'), username, avatarUrl: firstOf(rows, avatarKeys), bio: first(rows, 'Intro'), website: first(rows, 'Website'),
    location: first(rows, 'Location'), joinedAt: first(rows, 'Joined_Date'), followersCount: number(firstOf(rows, followerKeys) ?? ''), followingCount: number(firstOf(rows, followingKeys) ?? '')
  } : source === 'twsearchexport' && type === 'account' ? {
    displayName: first(rows, 'Name'), username, avatarUrl: first(rows, 'AvatarURL'), headerImageUrl: first(rows, 'ProfileBannerURL'),
    bio: first(rows, 'Bio'), website: first(rows, 'LinkInBio'), location: first(rows, 'Location'), joinedAt: first(rows, 'AccountCreateDate'),
    followersCount: number(first(rows, 'FollowersCount') ?? ''), followingCount: number(first(rows, 'FollowingCount') ?? '')
  } : source === 'twibot' && type === 'account' ? {
    displayName: first(rows, 'tweetAuthor'), username, location: first(rows, 'geo')
  } : source === 'twispo' && type === 'account' ? {
    displayName: first(rows, '名前'), username, bio: first(rows, '自己紹介'), joinedAt: first(rows, 'アカウント作成日'),
    followersCount: number(first(rows, 'フォロワー数') ?? ''), followingCount: number(first(rows, 'フォロー数') ?? '')
  } : source === 'xporter' && type === 'account' ? {
    displayName: firstOf(rows, xporterKeys.authorName), username, avatarUrl: firstOf(rows, avatarKeys), headerImageUrl: first(rows, 'ProfileBannerURL'),
    bio: first(rows, 'Bio'), website: first(rows, 'LinkInBio'), location: first(rows, 'Location'),
    followersCount: number(firstOf(rows, ['FollowersCount', 'followers_count', 'Followers Count']) ?? ''),
    followingCount: number(firstOf(rows, ['FollowingCount', 'following_count', 'Following Count']) ?? '')
  } : undefined
  const fallback = detectedQuery || (type === 'account' ? (username ? `@${username}` : '不明なアカウント') : '検索結果')
  const collection: Collection = {
    id: createId('collection'), type, title: fallback, query: type === 'account' ? username || fallback : detectedQuery || fallback, posts, accountProfile: profile,
    sourceName: filename, sourceFormat: format, importedAt: new Date().toISOString(), sourcePeriod: { from: params.from, to: params.to }
  }
  const sourceLabel = source === 'octoparse' ? 'Octoparse Twitter Scraper' : source === 'twsearchexport' ? 'TwSearchExport' : source === 'twibot' ? 'TwiBot' : source === 'twispo' ? 'ついすぽ -Tweet Export-' : source === 'xporter' ? 'XPorter' : 'TwExportly'
  return { collection, source: sourceLabel, warnings }
}
export async function importText(content: string | ArrayBuffer, filename: string): Promise<ImportResult> {
  const lowerFilename = filename.toLowerCase()
  if (lowerFilename.endsWith('.xlsx') || lowerFilename.endsWith('.xls')) {
    if (typeof content === 'string') throw new Error('XLSXファイルの読み込みにはバイナリデータが必要です')
    const XLSX = await import('xlsx')
    const workbook = XLSX.read(content, { type: 'array' })
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
    if (!firstSheet) throw new Error('XLSXに読み込めるシートがありません')
    const csv = XLSX.utils.sheet_to_csv(firstSheet, { blankrows: false })
    return importText(csv, filename.replace(/\.(xlsx|xls)$/i, '.csv'))
  }
  const textContent = typeof content === 'string' ? content : new TextDecoder().decode(content)
  const trimmed = textContent.trim()
  if (lowerFilename.endsWith('.jsonl')) {
    try {
      const records = trimmed.split(/\r?\n/).filter(Boolean).map((line, index) => {
        const parsed: unknown = JSON.parse(line)
        if (!isObject(parsed)) throw new Error(`${index + 1}行目がオブジェクトではありません。`)
        return parsed
      })
      const first = records[0]
      const looksLikeUserList = !!first && (
        String(first._type || '').endsWith('.User') ||
        (!!jsonString(first.username) && !('rawContent' in first) && !('text' in first) && !('retweetedTweet' in first))
      )
      if (looksLikeUserList) {
        const rows: Row[] = records.map(user => ({
          id: jsonString(user.id_str) || jsonString(user.id),
          name: jsonString(user.displayname) || jsonString(user.name),
          username: handle(jsonString(user.username)),
          description: jsonString(user.rawDescription) || jsonString(user.description),
          location: jsonString(user.location),
          url: jsonString(user.url),
          followers_count: user.followersCount != null ? String(user.followersCount) : '',
          following_count: user.friendsCount != null ? String(user.friendsCount) : '',
          tweet_count: user.statusesCount != null ? String(user.statusesCount) : '',
          listed_count: user.listedCount != null ? String(user.listedCount) : '',
          verified: user.verified === true || user.blue === true ? 'true' : '',
          protected: user.protected === true ? 'true' : '',
          created_at: jsonString(user.created) || jsonString(user.created_at),
          profile_image_url: jsonString(user.profileImageUrl) || jsonString(user.profile_image_url),
          profile_url: jsonString(user.url) || (jsonString(user.username) ? `https://x.com/${handle(jsonString(user.username))}` : '')
        }))
        return buildCollection(rows, 'JSON', filename)
      }
      return buildTwscrapeCollection(records, filename)
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('JSONLの形式が正しくありません。twscrapeのJSONLファイルを選択してください。')
      throw error
    }
  }
  if (lowerFilename.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      const records = Array.isArray(parsed)
        ? parsed
        : isObject(parsed)
        ? ['posts', 'tweets', 'statuses', 'data', 'users', 'followers', 'following'].flatMap(key => Array.isArray(parsed[key]) ? parsed[key] : [])
          : []
      const rows = records.filter(isObject).map(record => Object.fromEntries(Object.entries(record).map(([key, value]) => [
        key,
        typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value)
      ])) as Row)
      const looksLikeXporter = rows.length > 0
        && xporterKeys.id.some(key => key in rows[0])
        && xporterKeys.text.some(key => key in rows[0])
        && (xporterKeys.username.some(key => key in rows[0]) || avatarKeys.some(key => key in rows[0]))
      return looksLikeXporter || userListRows(rows) ? buildCollection(rows, 'JSON', filename) : buildXApiCollection(parsed, filename)
    }
    catch (error) {
      if (error instanceof SyntaxError) throw new Error('JSONの形式が正しくありません。')
      throw error
    }
  }
  if (lowerFilename.endsWith('.xml')) {
    const doc = new DOMParser().parseFromString(textContent, 'application/xml')
    if (doc.querySelector('parsererror')) throw new Error('XMLの形式が正しくありません。')
    const rows = [...doc.querySelectorAll('item')].map(item => Object.fromEntries([...item.children].map(el => [el.tagName, el.textContent ?? ''])))
    return buildCollection(rows, 'XML', filename)
  }
  const twibotHeader = /^id,tweetText,tweetURL,type,tweetAuthor,handle,/m.exec(textContent)
  const twibotQuery = /(?:contains\s+(?:hashtag|keyword|search)?\s*results\s+for|(?:search(?:\s+(?:query|keyword))?|keyword)\s*[:=])\s*['\"]([^'\"]+)/i.exec(textContent.slice(0, twibotHeader?.index ?? 0))?.[1]
  const csvContent = twibotHeader ? textContent.slice(twibotHeader.index) : textContent
  return new Promise((resolve, reject) => Papa.parse<Row>(csvContent, { header: true, skipEmptyLines: 'greedy', complete: result => {
    if (result.errors.length) reject(new Error(`CSVを解析できませんでした: ${result.errors[0].message}`))
    else { try { resolve(buildCollection(result.data, 'CSV', filename, { query: twibotQuery })) } catch (error) { reject(error) } }
  }, error: reject }))
}

const importFileCache = new WeakMap<File, Promise<ImportResult>>()
export function importFile(file: File): Promise<ImportResult> {
  const cached = importFileCache.get(file)
  if (cached) return cached
  const pending = (async () => {
  const isSpreadsheet = /\.(xlsx|xls)$/i.test(file.name)
  return importText(isSpreadsheet ? await file.arrayBuffer() : await file.text(), file.name)
  })().catch(error => {
    importFileCache.delete(file)
    throw error
  })
  importFileCache.set(file, pending)
  return pending
}
