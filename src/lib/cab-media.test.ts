import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clipboardYoutubeUrl,
  formatMediaClock,
  httpMediaUrl,
  parseYoutubeId,
  readYoutubeDuration,
  readYoutubePlayerState,
  readYoutubeSeconds,
  seekTouchClearsCenteredPlay,
  shouldResumeYoutube,
  YOUTUBE_SEEK_TOUCH_PX,
  youtubeEmbedUrl,
  youtubeHoldsWake,
  youtubeMessageOrigin,
} from "./cab-media.ts";

const ID = "dQw4w9WgXcQ";

describe("youtube links", () => {
  it("reads the usual share links and a bare id", () => {
    assert.equal(parseYoutubeId(`https://www.youtube.com/watch?v=${ID}`), ID);
    assert.equal(parseYoutubeId(`https://m.youtube.com/watch?v=${ID}&t=12`), ID);
    assert.equal(parseYoutubeId(`https://youtu.be/${ID}`), ID);
    assert.equal(parseYoutubeId(`https://www.youtube.com/shorts/${ID}`), ID);
    assert.equal(parseYoutubeId(`https://www.youtube.com/embed/${ID}?rel=0`), ID);
    assert.equal(parseYoutubeId(`https://music.youtube.com/watch?v=${ID}`), ID);
    assert.equal(parseYoutubeId(ID), ID);
  });

  it("rejects other sites and short ids", () => {
    assert.equal(parseYoutubeId(`https://example.com/watch?v=${ID}`), null);
    assert.equal(parseYoutubeId("https://youtube.com/watch?v=short"), null);
    assert.equal(parseYoutubeId(""), null);
    assert.equal(parseYoutubeId("not a link"), null);
  });

  it("builds a nocookie embed that can report play and pause", () => {
    const src = youtubeEmbedUrl(ID, "https://hay-left.netlify.app");
    const url = new URL(src);
    assert.equal(url.hostname, "www.youtube-nocookie.com");
    assert.equal(url.pathname, `/embed/${ID}`);
    assert.equal(url.searchParams.get("enablejsapi"), "1");
    assert.equal(url.searchParams.get("playsinline"), "1");
    assert.equal(url.searchParams.get("controls"), "0");
    assert.equal(url.searchParams.get("origin"), "https://hay-left.netlify.app");
    assert.equal(url.searchParams.get("start"), null);
  });

  it("starts a returning video where it left off", () => {
    const url = new URL(youtubeEmbedUrl(ID, "https://hay-left.netlify.app", 95.8));
    assert.equal(url.searchParams.get("start"), "95");
    assert.equal(new URL(youtubeEmbedUrl(ID, "https://hay-left.netlify.app", 0)).searchParams.get("start"), null);
  });

  it("reads a copied youtube link and ignores other clipboard text", () => {
    assert.equal(clipboardYoutubeUrl(`  https://youtu.be/${ID}  `), `https://youtu.be/${ID}`);
    assert.equal(clipboardYoutubeUrl("see you at the farm"), null);
  });

  it("keeps the saved place only when the player has jumped back to the start", () => {
    assert.equal(shouldResumeYoutube(0.2, 40), true);
    assert.equal(shouldResumeYoutube(40, 40), false);
    assert.equal(shouldResumeYoutube(0, 3), false);
    assert.equal(shouldResumeYoutube(null, 40), false);
    assert.equal(readYoutubeSeconds({ event: "infoDelivery", info: { currentTime: 12.5, playerState: 1 } }), 12.5);
    assert.equal(readYoutubeSeconds({ event: "onStateChange", info: 2 }), null);
  });

  it("treats playing and buffering as holding the screen", () => {
    assert.equal(youtubeHoldsWake(1), true);
    assert.equal(youtubeHoldsWake(3), true);
    assert.equal(youtubeHoldsWake(2), false);
    assert.equal(youtubeHoldsWake(0), false);
    assert.equal(youtubeHoldsWake(5), false);
    assert.equal(youtubeHoldsWake(-1), false);
  });

  it("reads a video length for the seek bar", () => {
    assert.equal(
      readYoutubeDuration({ event: "infoDelivery", info: { duration: 212.4, currentTime: 3 } }),
      212.4,
    );
    assert.equal(readYoutubeDuration({ event: "initialDelivery", info: { duration: 95 } }), 95);
    assert.equal(readYoutubeDuration('{"event":"infoDelivery","info":{"duration":40}}'), 40);
    assert.equal(readYoutubeDuration({ event: "infoDelivery", info: { currentTime: 4 } }), null);
    assert.equal(readYoutubeDuration({ event: "infoDelivery", info: { duration: 0 } }), null);
    assert.equal(readYoutubeDuration({ event: "infoDelivery", info: { duration: -2 } }), null);
    assert.equal(readYoutubeDuration({ event: "onStateChange", info: 1 }), null);
  });

  it("prints a short clock and keeps the seek touch target under the play button", () => {
    assert.equal(formatMediaClock(0), "0:00");
    assert.equal(formatMediaClock(9.9), "0:09");
    assert.equal(formatMediaClock(65), "1:05");
    assert.equal(formatMediaClock(3600), "1:00:00");
    assert.equal(formatMediaClock(-1), "0:00");
    assert.equal(formatMediaClock(Number.NaN), "0:00");
    assert.equal(YOUTUBE_SEEK_TOUCH_PX >= 44, true);
    // Mini card is w-56 with a 1px border. The picture is 16:9 inside that.
    const viewerHeight = ((224 - 2) * 9) / 16;
    assert.equal(seekTouchClearsCenteredPlay(viewerHeight), true);
    assert.equal(seekTouchClearsCenteredPlay(viewerHeight, viewerHeight), false);
    assert.equal(seekTouchClearsCenteredPlay(viewerHeight, 48, 20), false);
  });

  it("reads player state only from youtube messages", () => {
    assert.equal(youtubeMessageOrigin("https://www.youtube.com"), true);
    assert.equal(youtubeMessageOrigin("https://www.youtube-nocookie.com"), true);
    assert.equal(youtubeMessageOrigin("https://evil.example"), false);
    assert.equal(readYoutubePlayerState('{"event":"onStateChange","info":1}'), 1);
    assert.equal(readYoutubePlayerState({ event: "infoDelivery", info: { playerState: 2 } }), 2);
    assert.equal(readYoutubePlayerState({ event: "onReady" }), null);
    assert.equal(readYoutubePlayerState("nope"), null);
  });
});

describe("podcast links", () => {
  it("keeps http and https addresses and drops anything else", () => {
    assert.equal(httpMediaUrl("https://cdn.example/show/ep.mp3"), "https://cdn.example/show/ep.mp3");
    assert.equal(httpMediaUrl("http://cdn.example/ep.mp3?token=a"), "http://cdn.example/ep.mp3?token=a");
    assert.equal(httpMediaUrl("javascript:alert(1)"), null);
    assert.equal(httpMediaUrl("data:audio/wav;base64,AAA"), null);
    assert.equal(httpMediaUrl("https://user:pass@cdn.example/ep.mp3"), null);
    assert.equal(httpMediaUrl(""), null);
  });
});
