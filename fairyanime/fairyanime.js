/**
 * Fairy Anime Extension Module for Shirox / Sora / Luna / Dartotsu / Mojuru / Anymex
 * Author: Varomine
 * Site: https://fairyanime.net/
 * Stream Type: Server 2 (Abyss via Shirox Cloudflare Verification + networkFetch) with Main Server HLS Fallback
 * Version: 1.0.0
 */

const BASE_URL = "https://fairyanime.net";
const DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Mobile/15E148 Safari/604.1",
    "Referer": "https://fairyanime.net/"
};

function buildHeaders(customHeaders) {
    const merged = Object.assign({}, DEFAULT_HEADERS);
    if (typeof customHeaders === "string" && customHeaders.length > 0) {
        merged["Referer"] = encodeURI(customHeaders);
    } else if (customHeaders && typeof customHeaders === "object") {
        for (const key of Object.keys(customHeaders)) {
            const val = customHeaders[key];
            if (val !== undefined && val !== null) {
                merged[key] = key.toLowerCase() === "referer" ? encodeURI(String(val)) : String(val);
            }
        }
    }
    return merged;
}

async function httpGetFull(url, customHeaders) {
    try {
        const headers = buildHeaders(customHeaders);
        const target = encodeURI(url);
        let res;
        if (typeof fetchv2 !== "undefined") {
            res = await fetchv2(target, headers, "GET", null);
        } else if (typeof fetch !== "undefined") {
            res = await fetch(target, { headers: headers });
        }
        if (!res) return { status: 0, text: "", url: target };

        let text = "";
        if (typeof res.text === "function") {
            text = await res.text();
        } else if (typeof res === "string") {
            text = res;
        }
        const status = typeof res.status === "number" ? res.status : 200;
        const finalUrl = res.url || target;
        return { status: status, text: text || "", url: finalUrl };
    } catch (err) {
        console.error("[FairyAnime] httpGet error for " + url + ": " + err.message);
        return { status: 0, text: "", url: url };
    }
}

async function httpGet(url, customHeaders) {
    const res = await httpGetFull(url, customHeaders);
    return res.text || null;
}

async function httpPost(url, payload, customHeaders) {
    try {
        const postHeaders = Object.assign(buildHeaders(customHeaders), {
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            "Origin": BASE_URL
        });

        let res;
        if (typeof fetchv2 !== "undefined") {
            res = await fetchv2(url, postHeaders, "POST", payload);
        } else if (typeof fetch !== "undefined") {
            res = await fetch(url, {
                method: "POST",
                headers: postHeaders,
                body: payload
            });
        }
        if (!res) return null;

        if (typeof res.text === "function") {
            return await res.text();
        } else if (typeof res === "string") {
            return res;
        }
        return null;
    } catch (err) {
        console.error("[FairyAnime] httpPost error for " + url + ": " + err.message);
        return null;
    }
}

function decodeHtmlEntities(str) {
    if (!str) return "";
    return str
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&nbsp;/g, " ");
}

function parseAnimeCards(html) {
    const results = [];
    const seenHrefs = new Set();
    if (!html || html === "undefined") return results;

    // Match each movie card container (works for both /query/ search results and home/category pages)
    const cardRegex = /<div[^>]+class=["'][^"']*latest-movie-img-container[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/gi;
    let match;

    while ((match = cardRegex.exec(html)) !== null) {
        const cardHtml = match[1];

        // Extract href (prefer movie-title link, fallback to ico-play link)
        const titleBlockMatch = cardHtml.match(/<div[^>]+class=["'][^"']*movie-title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
        const titleLinkMatch = titleBlockMatch
            ? titleBlockMatch[1].match(/<a[^>]+href=["'](https?:\/\/fairyanime\.net\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
            : null;
        const playLinkMatch = cardHtml.match(/<a[^>]+href=["'](https?:\/\/fairyanime\.net\/[^"']+)["'][^>]*>/i);

        const href = titleLinkMatch ? titleLinkMatch[1].trim() : (playLinkMatch ? playLinkMatch[1].trim() : "");
        if (!href || seenHrefs.has(href)) continue;
        if (href.includes("/category/") || href.includes("/genre/") || href.includes("/status/") || href.includes("/blog/")) continue;

        // Extract title
        let title = titleLinkMatch ? titleLinkMatch[2].replace(/<[^>]+>/g, "").trim() : "";
        if (!title) {
            const altMatch = cardHtml.match(/alt=["']([^"']+)["']/i);
            title = altMatch ? altMatch[1].trim() : "";
        }
        title = decodeHtmlEntities(title);
        if (!title || title.toLowerCase() === "play") continue;

        // Extract image (prefer data-src for lazy-loaded uploads, fallback to src)
        const dataSrcMatch = cardHtml.match(/data-src=["'](https?:\/\/[^"']+)["']/i);
        const uploadSrcMatch = cardHtml.match(/<img[^>]+src=["'](https?:\/\/fairyanime\.net\/uploads\/[^"']+)["']/i);
        const anyImgMatch = cardHtml.match(/<img[^>]+src=["']([^"']+)["']/i);

        let image = "";
        if (dataSrcMatch) {
            image = dataSrcMatch[1];
        } else if (uploadSrcMatch) {
            image = uploadSrcMatch[1];
        } else if (anyImgMatch && !anyImgMatch[1].includes("play-button")) {
            image = anyImgMatch[1];
        }
        if (image.startsWith("//")) image = "https:" + image;
        else if (image.startsWith("/")) image = BASE_URL + image;

        seenHrefs.add(href);
        results.push({
            title: title,
            image: image,
            href: href
        });
    }

    return results;
}

// ─── Search Results (AJAX POST /query/ with SubThai Catalog Fallback) ───
async function searchResults(keyword) {
    try {
        const query = keyword ? keyword.trim() : "";
        let results = [];

        if (query !== "") {
            const payload = `query=${encodeURIComponent(query)}`;
            const html = await httpPost(`${BASE_URL}/query/`, payload, `${BASE_URL}/search/`);
            results = parseAnimeCards(html);
        }

        // Fallback for empty query or 0 results: load homepage / subthai catalog
        if (results.length === 0) {
            const html = await httpGet(`${BASE_URL}/category/ซับไทย/`);
            results = parseAnimeCards(html);
        }

        if (results.length === 0) {
            const html = await httpGet(`${BASE_URL}/`);
            results = parseAnimeCards(html);
        }

        return JSON.stringify(results);
    } catch (error) {
        console.error("[FairyAnime] searchResults error: " + error.message);
        return JSON.stringify([]);
    }
}

// ─── Extract Details ───
async function extractDetails(url) {
    try {
        const baseUrl = url.split("?")[0];
        const html = await httpGet(baseUrl);
        if (!html || html === "undefined") {
            return JSON.stringify([{
                description: "No details available.",
                aliases: "Fairy Anime",
                airdate: "N/A"
            }]);
        }

        const titleMatch = html.match(/<div[^>]+class=["'][^"']*post-title[^"']*["'][^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i) ||
                           html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
                           html.match(/<title>([^<]+)<\/title>/i);
        let title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, "").trim()) : "Fairy Anime";
        title = title.replace(/\s*-\s*FairyAnime[\s\S]*$/i, "").trim();

        const synopsisMatch = html.match(/<div[^>]+id=["']synopsis["'][^>]*>([\s\S]*?)<\/div>/i);
        const metaDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
        let description = "รับชมอนิเมะออนไลน์ฟรี ซับไทย พากย์ไทย ที่ FairyAnime";
        if (synopsisMatch) {
            const cleanSyn = decodeHtmlEntities(
                synopsisMatch[1]
                    .replace(/<br\s*\/?>/gi, "\n")
                    .replace(/<[^>]+>/g, "")
                    .trim()
            );
            if (cleanSyn) description = cleanSyn;
        } else if (metaDescMatch && metaDescMatch[1]) {
            description = decodeHtmlEntities(metaDescMatch[1].trim());
        }

        const yearMatch = html.match(/\b(202\d|201\d)\b/);
        const airdate = yearMatch ? yearMatch[1] : "N/A";

        return JSON.stringify([{
            description: description,
            aliases: title,
            airdate: airdate
        }]);
    } catch (error) {
        console.error("[FairyAnime] extractDetails error: " + error.message);
        return JSON.stringify([{
            description: "Error loading details",
            aliases: "Fairy Anime",
            airdate: "N/A"
        }]);
    }
}

// ─── Extract Episodes ───
async function extractEpisodes(url) {
    try {
        const baseUrl = url.split("?")[0];

        // If a direct /watch/*.html URL is passed, return it as episode 1
        if (/\/watch\/[^"'/]+\.html/i.test(baseUrl)) {
            return JSON.stringify([{
                href: baseUrl,
                number: 1
            }]);
        }

        const html = await httpGet(baseUrl);
        if (!html || html === "undefined") {
            return JSON.stringify([{
                href: baseUrl,
                number: 1
            }]);
        }

        const episodes = [];
        const seenHrefs = new Set();
        const epRegex = /<a[^>]+href=["'](https?:\/\/fairyanime\.net\/watch\/([^"']+)\.html)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let match;

        while ((match = epRegex.exec(html)) !== null) {
            const href = match[1].trim();
            const epText = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, "").trim());

            if (seenHrefs.has(href)) continue;

            // Prioritize Thai "ตอนที่ XX" or "EP XX" before falling back to generic digits
            const numMatch = epText.match(/ตอนที่\s*([0-9.]+)/i) ||
                             epText.match(/EP\.?\s*([0-9.]+)/i) ||
                             epText.match(/OVA\s*([0-9.]+)/i) ||
                             epText.match(/([0-9.]+)\s*(?:ซับไทย|พากย์ไทย|$)/i);
            const number = numMatch ? parseFloat(numMatch[1]) : (episodes.length + 1);

            seenHrefs.add(href);
            episodes.push({
                href: href,
                number: number
            });
        }

        if (episodes.length === 0) {
            episodes.push({
                href: baseUrl,
                number: 1
            });
        }

        episodes.sort((a, b) => a.number - b.number);
        return JSON.stringify(episodes);
    } catch (error) {
        console.error("[FairyAnime] extractEpisodes error: " + error.message);
        return JSON.stringify([{
            href: url,
            number: 1
        }]);
    }
}

// ─── Helpers for Stream Extraction ───
function isCloudflareChallenge(status, body) {
    if (status === 403 || status === 503) return true;
    if (!body) return false;
    const lower = body.toLowerCase();
    return (
        lower.includes("<title>just a moment") ||
        lower.includes("challenges.cloudflare.com") ||
        lower.includes("cf-turnstile") ||
        lower.includes("orchestrate/chl_page")
    );
}

function extractDirectMediaUrls(text) {
    const found = [];
    const seen = new Set();
    if (!text) return found;

    const patterns = [
        /https?:\/\/[^"'\\\s<>]+\.m3u8(?:[^"'\\\s<>]*)?/gi,
        /https?:\/\/[^"'\\\s<>]+\.mp4(?:[^"'\\\s<>]*)?/gi
    ];

    for (const regex of patterns) {
        let m;
        while ((m = regex.exec(text)) !== null) {
            const u = decodeHtmlEntities(m[0].replace(/\\\//g, "/"));
            if (seen.has(u)) continue;
            // Skip ad videos
            if (/ufazeed|hydra888|googles\.video|cdend\.com/i.test(u)) continue;
            seen.add(u);
            found.push(u);
        }
    }
    return found;
}

// ─── Extract Stream URL (Server 2 Abyss via Shirox Verify + networkFetch, Main Server Fallback) ───
async function extractStreamUrl(url) {
    try {
        const baseUrl = url.split("?")[0];
        const watchIdMatch = baseUrl.match(/\/watch\/([^"'/]+)\.html/i);
        if (!watchIdMatch) {
            return JSON.stringify({ streams: [], subtitle: "" });
        }

        const watchId = watchIdMatch[1];
        const playerBaseUrl = `${BASE_URL}/base/${watchId}/`;
        const baseHtml = await httpGet(playerBaseUrl, baseUrl);
        if (!baseHtml || baseHtml === "undefined") {
            return JSON.stringify({ streams: [], subtitle: "" });
        }

        const mainAppMatch = baseHtml.match(/var\s+webmainapp\s*=\s*["']([^"']+)["']/i);
        const webmainapp = mainAppMatch ? mainAppMatch[1] : "https://streaming.tonytonychopper.com/";
        const pbMatch = baseHtml.match(/playback\/[a-z]\/([a-zA-Z0-9_-]+)/i);

        if (!pbMatch) {
            return JSON.stringify({ streams: [], subtitle: "" });
        }

        const pbId = pbMatch[1];
        const streams = [];
        const seenUrls = new Set();
        let hitCloudflareOnAbyss = false;

        // ── 1. Server 2 (Abyss via playback/y -> player.marimo.me -> abysscdn.com) ──
        try {
            const pb2Url = `${webmainapp}playback/y/${pbId}/`;
            const pb2Html = await httpGet(pb2Url, playerBaseUrl);

            let marimoUrl = null;
            if (pb2Html) {
                const marimoMatch = pb2Html.match(/<iframe[^>]+src=["'](https?:\/\/player\.marimo\.me[^"']+)["']/i);
                if (marimoMatch) {
                    marimoUrl = decodeHtmlEntities(marimoMatch[1]);
                }
            }

            let abyssUrl = null;
            if (marimoUrl) {
                const marimoHtml = await httpGet(marimoUrl, webmainapp);
                if (marimoHtml) {
                    const abyssMatch = marimoHtml.match(/<iframe[^>]+src=["'](https?:\/\/(?:www\.)?(?:abysscdn\.com|abyssplayer\.com)[^"']+)["']/i);
                    if (abyssMatch) {
                        abyssUrl = decodeHtmlEntities(abyssMatch[1]);
                    }
                }
            } else if (pb2Html) {
                const directAbyssMatch = pb2Html.match(/<iframe[^>]+src=["'](https?:\/\/(?:www\.)?(?:abysscdn\.com|abyssplayer\.com)[^"']+)["']/i);
                if (directAbyssMatch) {
                    abyssUrl = decodeHtmlEntities(directAbyssMatch[1]);
                }
            }

            if (abyssUrl) {
                // Step 1a: Request Abyss via fetchv2 so Shirox detects Cloudflare Turnstile
                // and presents the built-in user "Verify" button when unverified.
                const abyssRes = await httpGetFull(abyssUrl, {
                    "Referer": "https://player.marimo.me/"
                });

                if (isCloudflareChallenge(abyssRes.status, abyssRes.text)) {
                    hitCloudflareOnAbyss = true;
                } else {
                    // Step 1b: Parse direct media URLs from verified HTML response
                    const htmlStreams = extractDirectMediaUrls(abyssRes.text);
                    for (const sUrl of htmlStreams) {
                        if (seenUrls.has(sUrl)) continue;
                        seenUrls.add(sUrl);
                        streams.push({
                            title: "FairyAnime • Server 2 (Abyss Direct)",
                            streamUrl: sUrl,
                            url: sUrl,
                            headers: {
                                "User-Agent": DEFAULT_HEADERS["User-Agent"],
                                "Referer": "https://abysscdn.com/"
                            }
                        });
                    }

                    // Step 1c: If Shirox's networkFetch WKWebView sniffer is available and no direct
                    // stream was found in raw HTML, capture live media requests from Abyss player.
                    if (streams.length === 0 && typeof networkFetch === "function") {
                        try {
                            const nf = await networkFetch(abyssUrl, {
                                timeoutSeconds: 12,
                                headers: {
                                    "Referer": "https://player.marimo.me/"
                                },
                                returnHTML: true,
                                returnCookies: true
                            });

                            if (nf && Array.isArray(nf.requests)) {
                                for (const reqItem of nf.requests) {
                                    const reqUrl = typeof reqItem === "string" ? reqItem : (reqItem && reqItem.url ? reqItem.url : "");
                                    if (!reqUrl) continue;
                                    if (/\.(m3u8|mp4)(\?|$)/i.test(reqUrl) || /\/master\.m3u8|\/playlist\.m3u8|\/index\.m3u8/i.test(reqUrl)) {
                                        if (/ufazeed|hydra888|googles\.video|cdend\.com/i.test(reqUrl)) continue;
                                        if (seenUrls.has(reqUrl)) continue;
                                        seenUrls.add(reqUrl);
                                        streams.push({
                                            title: "FairyAnime • Server 2 (Abyss)",
                                            streamUrl: reqUrl,
                                            url: reqUrl,
                                            headers: {
                                                "User-Agent": DEFAULT_HEADERS["User-Agent"],
                                                "Referer": "https://abysscdn.com/"
                                            }
                                        });
                                    }
                                }
                            }

                            if (streams.length === 0 && nf && nf.html) {
                                const nfStreams = extractDirectMediaUrls(nf.html);
                                for (const sUrl of nfStreams) {
                                    if (seenUrls.has(sUrl)) continue;
                                    seenUrls.add(sUrl);
                                    streams.push({
                                        title: "FairyAnime • Server 2 (Abyss)",
                                        streamUrl: sUrl,
                                        url: sUrl,
                                        headers: {
                                            "User-Agent": DEFAULT_HEADERS["User-Agent"],
                                            "Referer": "https://abysscdn.com/"
                                        }
                                    });
                                }
                            }
                        } catch (nfErr) {
                            console.error("[FairyAnime] networkFetch error: " + nfErr.message);
                        }
                    }
                }
            }
        } catch (err2) {
            console.error("[FairyAnime] Server 2 error: " + err2.message);
        }

        // If Server 2 hit Cloudflare Turnstile, return empty streams immediately so Shirox
        // displays the orange "Blocked by Cloudflare -> Verify" button for the user to tap.
        if (hitCloudflareOnAbyss && streams.length === 0) {
            return JSON.stringify({
                streams: [],
                url: "",
                streamUrl: "",
                subtitle: ""
            });
        }

        // ── 2. Server 1 Fallback (Main Server HLS via playback/v -> anime.tonytonychopper.net) ──
        try {
            const pb1Url = `${webmainapp}playback/v/${pbId}/`;
            const pb1Html = await httpGet(pb1Url, playerBaseUrl);
            const iframeMatch = pb1Html
                ? pb1Html.match(/<iframe[^>]+src=["'](https?:\/\/anime\.tonytonychopper\.net\/v2\/[a-zA-Z0-9_-]+)["']/i)
                : null;

            if (iframeMatch) {
                const codeMatch = iframeMatch[1].match(/\/v2\/([a-zA-Z0-9_-]+)/);
                if (codeMatch) {
                    const hlsMasterUrl = `https://anime.tonytonychopper.net/file2/${codeMatch[1]}/`;
                    if (!seenUrls.has(hlsMasterUrl)) {
                        seenUrls.add(hlsMasterUrl);
                        streams.push({
                            title: "FairyAnime • Server 1 (Main HLS)",
                            streamUrl: hlsMasterUrl,
                            url: hlsMasterUrl,
                            headers: {
                                "User-Agent": DEFAULT_HEADERS["User-Agent"],
                                "Referer": "https://anime.tonytonychopper.net/",
                                "Accept": "*/*"
                            }
                        });
                    }
                }
            }
        } catch (err1) {
            console.error("[FairyAnime] Server 1 fallback error: " + err1.message);
        }

        const primaryStream = streams.length > 0 ? streams[0].streamUrl : "";

        return JSON.stringify({
            streams: streams,
            url: primaryStream,
            streamUrl: primaryStream,
            subtitle: ""
        });
    } catch (error) {
        console.error("[FairyAnime] extractStreamUrl error: " + error.message);
        return JSON.stringify({ streams: [], subtitle: "" });
    }
}
