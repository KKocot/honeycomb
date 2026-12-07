import { DefaultRenderer, build_default_options } from "../src/index";

const TOKEN = "ab".repeat(12);
const WRONG_TOKEN = "cd".repeat(12);
const YT_ID = "dQw4w9WgXcQ";
const VIMEO_ID = "123456789";
const EXT_CLASS = "ext-link";

function make_renderer(): DefaultRenderer {
  return new DefaultRenderer(
    build_default_options({ cssClassForExternalLinks: EXT_CLASS }),
  );
}

function render(input: string): string {
  return make_renderer().render(input);
}

function count(html: string, re: RegExp): number {
  return (html.match(re) ?? []).length;
}

function iframe_count(html: string): number {
  return count(html, /<iframe\b/gi);
}

function video_wrapper_count(html: string): number {
  return count(html, /class="[^"]*\bvideoWrapper\b[^"]*"/g);
}

function anchors_with_href(html: string): string[] {
  return html.match(/<a\b[^>]*\bhref="[^"]*"[^>]*>/gi) ?? [];
}

function mock_random_bytes(byte: number): void {
  vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(
    <T extends ArrayBufferView | null>(array: T): T => {
      if (array) {
        new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(
          byte,
        );
      }
      return array;
    },
  );
}

function expect_no_marker_leak(html: string): void {
  expect(html).not.toContain(TOKEN);
  expect(html).not.toContain("~~~ embed");
}

function expect_safe_links(html: string): void {
  const anchors = anchors_with_href(html);
  expect(anchors.length).toBeGreaterThan(0);
  for (const a of anchors) {
    expect(a).toContain('rel="nofollow noopener"');
    expect(a).toContain(`class="${EXT_CLASS}"`);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("embed marker — honest content (K1)", () => {
  beforeEach(() => {
    mock_random_bytes(0xab);
  });

  it("embeds a YouTube URL in plain text exactly once", () => {
    const html = render(`Watch https://youtu.be/${YT_ID} now`);
    expect(video_wrapper_count(html)).toBe(1);
    expect(count(html, new RegExp(`data-youtube-id="${YT_ID}"`, "g"))).toBe(1);
    expect_no_marker_leak(html);
  });

  it("embeds a Vimeo URL in plain text as exactly one iframe", () => {
    const html = render(`Watch https://vimeo.com/${VIMEO_ID} now`);
    expect(iframe_count(html)).toBe(1);
    expect(video_wrapper_count(html)).toBe(1);
    expect_no_marker_leak(html);
  });

  it("does not leak the marker for a YouTube URL nested inside another URL", () => {
    const html = render(
      `see https://evil.tld/?u=https://youtu.be/${YT_ID} here`,
    );
    expect_no_marker_leak(html);
    expect_safe_links(html);
  });

  it("does not leak the marker for a YouTube URL in parentheses", () => {
    const html = render(`video (https://youtu.be/${YT_ID}) here`);
    expect_no_marker_leak(html);
  });

  it("does not leak the marker for a YouTube URL after #", () => {
    const html = render(`tag #https://youtu.be/${YT_ID} here`);
    expect_no_marker_leak(html);
  });

  it("does not leak the marker for a YouTube URL after @", () => {
    const html = render(`ping @https://youtu.be/${YT_ID} here`);
    expect_no_marker_leak(html);
  });

  it("does not leak the marker for a YouTube URL inside <details>", () => {
    const html = render(
      `<details><summary>more</summary>https://youtu.be/${YT_ID}</details>`,
    );
    expect_no_marker_leak(html);
  });

  it("does not leak the marker for a YouTube URL inside <center>", () => {
    const html = render(`<center>https://youtu.be/${YT_ID}</center>`);
    expect_no_marker_leak(html);
  });

  it("keeps rel and class on regular links next to an embed", () => {
    const html = render(
      `[docs](https://example.com/page) and https://youtu.be/${YT_ID}`,
    );
    expect_safe_links(html);
    expect_no_marker_leak(html);
  });
});

describe("embed marker — crypto unavailable (K1)", () => {
  it("renders the link without embeds and without throwing", () => {
    vi.stubGlobal("crypto", undefined);
    expect(globalThis.crypto).toBeUndefined();

    let html = "";
    expect(() => {
      html = render(`Watch https://youtu.be/${YT_ID} now`);
    }).not.toThrow();

    expect(html).toMatch(/<a\b[^>]*href="https:\/\/youtu\.be\/dQw4w9WgXcQ"/);
    expect(iframe_count(html)).toBe(0);
    expect(video_wrapper_count(html)).toBe(0);
    expect(html).not.toContain("~~~ embed");
    expect_safe_links(html);
  });

  it("restores crypto after the stub", () => {
    expect(typeof globalThis.crypto?.getRandomValues).toBe("function");
  });
});

describe("embed marker — attacker vectors without the token (K2)", () => {
  beforeEach(() => {
    mock_random_bytes(0xab);
  });

  const legacy_markers = [
    `~~~ embed:${YT_ID} youtube ~~~`,
    `~~~ embed:${VIMEO_ID} vimeo ~~~`,
  ];

  const guessed_markers = [
    `~~~ embed:${WRONG_TOKEN}:${YT_ID} youtube ~~~`,
    `~~~ embed:${WRONG_TOKEN} ${YT_ID} youtube ~~~`,
    `~~~ embed:${YT_ID} youtube ${WRONG_TOKEN} ~~~`,
    `~~~ embed-${WRONG_TOKEN}:${YT_ID} youtube ~~~`,
    `~~~ ${WRONG_TOKEN} embed:${VIMEO_ID} vimeo ~~~`,
    `~~~ embed:${VIMEO_ID} vimeo ${WRONG_TOKEN} ~~~`,
  ];

  function expect_no_embed(input: string): void {
    const html = render(input);
    expect(iframe_count(html)).toBe(0);
    expect(video_wrapper_count(html)).toBe(0);
    expect(html).not.toContain(TOKEN);
  }

  it("ignores a marker in img alt", () => {
    for (const m of legacy_markers) {
      expect_no_embed(`<img src="https://example.com/a.png" alt="${m}" />`);
    }
  });

  it("ignores a marker in a title attribute", () => {
    for (const m of legacy_markers) {
      expect_no_embed(`<a href="https://example.com" title="${m}">x</a>`);
    }
  });

  it("ignores a marker in href", () => {
    for (const m of legacy_markers) {
      expect_no_embed(`<a href="${m}">x</a>`);
    }
  });

  it("ignores a marker in img src", () => {
    for (const m of legacy_markers) {
      expect_no_embed(`<img src="${m}" />`);
    }
  });

  it("ignores a marker inside an HTML comment", () => {
    for (const m of legacy_markers) {
      expect_no_embed(`text <!-- ${m} --> more`);
    }
  });

  it("ignores a URL-encoded marker in text and href", () => {
    for (const m of legacy_markers) {
      const encoded = encodeURIComponent(m);
      expect_no_embed(`text ${encoded} more`);
      expect_no_embed(`<a href="https://example.com/?q=${encoded}">x</a>`);
    }
  });

  it("ignores a marker built from HTML entities", () => {
    expect_no_embed(`&#126;~~ embed:${YT_ID} youtube ~~~`);
    expect_no_embed(
      `&#x7e;&#x7e;&#x7e; embed:${VIMEO_ID} vimeo &#x7e;&#x7e;&#x7e;`,
    );
    expect_no_embed(`&tilde;~~ embed:${VIMEO_ID} vimeo ~~~`);
  });

  it("ignores a marker split by tags", () => {
    expect_no_embed(`~~~ <b>embed</b>:${YT_ID} youtube ~~~`);
    expect_no_embed(`~~<i></i>~ embed:${VIMEO_ID} vimeo ~~~`);
    expect_no_embed(`<p>~~~ embed:</p><p>${VIMEO_ID} vimeo ~~~</p>`);
  });

  it("ignores a marker glued together by sanitization", () => {
    expect_no_embed(`~~~ <x></x>embed:${YT_ID} youtube ~~~`);
    expect_no_embed(`~~~ <x></x>embed:${VIMEO_ID} vimeo ~~~`);
    expect_no_embed(`~~~ <script></script>embed:${VIMEO_ID} vimeo ~~~`);
    expect_no_embed(`<html>~~~ <foo>embed:${VIMEO_ID} vimeo</foo> ~~~</html>`);
  });

  it("ignores a legacy marker written as plain text", () => {
    for (const m of legacy_markers) {
      expect_no_embed(`before ${m} after`);
    }
  });

  it("ignores markers with a guessed format and a wrong token", () => {
    for (const m of guessed_markers) {
      expect_no_embed(`before ${m} after`);
      expect_no_embed(`<p>${m}</p>`);
    }
  });
});
