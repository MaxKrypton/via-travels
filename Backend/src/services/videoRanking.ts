/**
 * Orders the Explore feed.
 *
 * Each video gets points for what people did with it, for being new, and for matching
 * places this person already liked. A little chance is mixed in so new videos get seen
 * and the feed changes between visits.
 */

type FeedVideo = {
  id: string;
  hotel_id: string;
  created_at: Date;
  view_count: number | null;
  likes: number;
  saves: number;
  hotel: { location: string | null } | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const scoreVideo = (video: FeedVideo, favouriteCities: Set<string>, now = Date.now()): number => {
  const views = video.view_count ?? 0;
  // Saving means "I might go", so it counts for more than a like. Dividing by views stops
  // an old video from winning only because it has been shown more often.
  const interest = (video.likes * 2 + video.saves * 4) / Math.sqrt(views + 10);
  const ageDays = Math.max(0, (now - new Date(video.created_at).getTime()) / DAY_MS);
  const freshness = 2 * Math.exp(-ageDays / 14);
  const familiar = video.hotel?.location && favouriteCities.has(video.hotel.location) ? 1.5 : 0;
  return 1 + interest + freshness + familiar;
};

export const rankVideoFeed = <T extends FeedVideo>(
  videos: T[],
  liked: Set<string>,
  saved: Set<string>,
  random: () => number = Math.random,
): (T & { is_liked: boolean; is_saved: boolean })[] => {
  const favouriteCities = new Set(
    videos
      .filter((v) => (liked.has(v.id) || saved.has(v.id)) && v.hotel?.location)
      .map((v) => v.hotel!.location as string),
  );

  const queue = videos
    .map((video) => ({ video, score: scoreVideo(video, favouriteCities) * (0.75 + random() * 0.5) }))
    .sort((a, b) => b.score - a.score)
    .map(({ video }) => ({ ...video, is_liked: liked.has(video.id), is_saved: saved.has(video.id) }));

  // Never show the same hotel twice in a row while there is another to show.
  const feed: typeof queue = [];
  while (queue.length > 0) {
    const last = feed[feed.length - 1];
    const next = queue.findIndex((video) => video.hotel_id !== last?.hotel_id);
    feed.push(...queue.splice(Math.max(0, next), 1));
  }
  return feed;
};
