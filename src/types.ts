export type CollectionType = 'account' | 'keyword' | 'hashtag'
export type AudienceType = 'followers' | 'following' | 'verified_followers'
export type PostType = 'tweet' | 'reply' | 'quote' | 'repost' | 'unknown'

export type Media = { type?: string; url: string; posterUrl?: string; altText?: string }
export type EmbeddedPost = {
  id?: string; text: string; createdAt?: string; authorName?: string; username?: string; authorAvatarUrl?: string; postUrl?: string; type?: PostType
  media?: Media[]; urls?: string[]; replyCount?: number; repostCount?: number; likeCount?: number; viewCount?: number; quoteCount?: number; sourceBookmarkCount?: number; quotedPost?: EmbeddedPost
}
export type Post = {
  id: string; text: string; createdAt: string; authorId?: string; authorName?: string; username?: string
  authorAvatarUrl?: string; authorAvatarUrlCapturedAt?: number
  authorAvatarUrlFallbacks?: Array<string | { url: string; capturedAt: number }>
  language?: string; type?: PostType; media?: Media[]; hashtags?: string[]; urls?: string[]
  article?: { title?: string; url?: string; body?: string }
  replyCount?: number; repostCount?: number; likeCount?: number; viewCount?: number; quoteCount?: number; sourceBookmarkCount?: number; conversationId?: string
  client?: string; postUrl?: string; quotedPost?: EmbeddedPost; repliedPost?: EmbeddedPost; repostedPost?: EmbeddedPost
  replyToPostId?: string; replyToUsername?: string; sourceNames?: string[]; raw?: Record<string, string>
}
export type Profile = {
  displayName?: string; username?: string; avatarUrl?: string; avatarUrlCapturedAt?: number
  avatarUrlFallbacks?: Array<string | { url: string; capturedAt: number }>; customAvatarUrl?: string; headerImageUrl?: string; bio?: string
  location?: string; website?: string; joinedAt?: string; followersCount?: number; followingCount?: number; followersUpdatedAt?: number; followingUpdatedAt?: number
}
export type AudienceUser = {
  id: string; name: string; username: string; bio?: string; location?: string; url?: string
  followersCount?: number; followingCount?: number; tweetCount?: number; listedCount?: number
  verified?: boolean; protected?: boolean; createdAt?: string; profileImageUrl?: string; profileImageUrlCapturedAt?: number
  profileImageUrlFallbacks?: Array<string | { url: string; capturedAt: number }>; profileUrl?: string
}
export type Collection = {
  id: string; type: CollectionType; title: string; query: string; posts: Post[]; accountProfile?: Profile
  dataKind?: 'posts' | 'audience'; audienceType?: AudienceType; audienceOwner?: string; people?: AudienceUser[]
  audiences?: Partial<Record<AudienceType, AudienceUser[]>>
  sourceName: string; sourceFormat: 'CSV' | 'XML' | 'JSON'; importedAt: string; sourcePeriod?: { from?: string; to?: string }
  sourceText?: string; originalSourceText?: string
}
export type ImportResult = { collection: Collection; source: string; warnings: string[] }
