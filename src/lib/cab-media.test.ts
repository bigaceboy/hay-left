import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  httpMediaUrl,
  parseYoutubeId,
  readYoutubePlayerState,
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
    assert.equal(url.searchParams.get("origin"), "https://hay-left.netlify.app");
  });

  it("treats playing and buffering as holding the screen", () => {
    assert.equal(youtubeHoldsWake(1), true);
    assert.equal(youtubeHoldsWake(3), true);
    assert.equal(youtubeHoldsWake(2), false);
    assert.equal(youtubeHoldsWake(0), false);
    assert.equal(youtubeHoldsWake(5), false);
    assert.equal(youtubeHoldsWake(-1), false);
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
