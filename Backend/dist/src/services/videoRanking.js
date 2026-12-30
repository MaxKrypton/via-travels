"use strict";
/**
 * Orders the Explore feed.
 *
 * Each video gets points for what people did with it, for being new, and for matching
 * places this person already liked. A little chance is mixed in so new videos get seen
 * and the feed changes between visits.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.rankVideoFeed = exports.scoreVideo = void 0;
const DAY_MS = 24 * 60 * 60 * 1000;
const scoreVideo = (video, favouriteCities, now = Date.now()) => {
    var _a, _b;
    const views = (_a = video.view_count) !== null && _a !== void 0 ? _a : 0;
    // Saving means "I might go", so it counts for more than a like. Dividing by views stops
    // an old video from winning only because it has been shown more often.
    const interest = (video.likes * 2 + video.saves * 4) / Math.sqrt(views + 10);
    const ageDays = Math.max(0, (now - new Date(video.created_at).getTime()) / DAY_MS);
    const freshness = 2 * Math.exp(-ageDays / 14);
    const familiar = ((_b = video.hotel) === null || _b === void 0 ? void 0 : _b.location) && favouriteCities.has(video.hotel.location) ? 1.5 : 0;
    return 1 + interest + freshness + familiar;
};
exports.scoreVideo = scoreVideo;
const rankVideoFeed = (videos, liked, saved, random = Math.random) => {
    const favouriteCities = new Set(videos
        .filter((v) => { var _a; return (liked.has(v.id) || saved.has(v.id)) && ((_a = v.hotel) === null || _a === void 0 ? void 0 : _a.location); })
        .map((v) => v.hotel.location));
    const queue = videos
        .map((video) => ({ video, score: (0, exports.scoreVideo)(video, favouriteCities) * (0.75 + random() * 0.5) }))
        .sort((a, b) => b.score - a.score)
        .map(({ video }) => (Object.assign(Object.assign({}, video), { is_liked: liked.has(video.id), is_saved: saved.has(video.id) })));
    // Never show the same hotel twice in a row while there is another to show.
    const feed = [];
    while (queue.length > 0) {
        const last = feed[feed.length - 1];
        const next = queue.findIndex((video) => video.hotel_id !== (last === null || last === void 0 ? void 0 : last.hotel_id));
        feed.push(...queue.splice(Math.max(0, next), 1));
    }
    return feed;
};
exports.rankVideoFeed = rankVideoFeed;
