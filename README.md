# Steam Points Shop Search

Makeshift search function for the Steam Points Shop, localised entirely within your web browser.
**Check it out here: https://daniel-tran.github.io/steam-points-shop-search/**

You can also read the technical notes about how this search functionality has been implemented here: https://github.com/daniel-tran/steam-points-shop-search/wiki

# How to run locally

## Setup

1. Node 16.13.2 or higher
2. npm 8.1.2 or higher (included with the standard Node installer)

Install dependencies once after cloning:

```bash
npm install
```

## View pre-generated data

You can run the search app without regenerating `docs/data.js`:

- **With the built-in local server (recommended):** Run `npm start` and open `http://localhost:3000` (or the `port` configured in `docs/config.json`). This serves `docs/`, enables `docs/config.json`, and powers the optional Admin Refresh feature.
- **With any static host or file server:** Serve the `docs/` folder (e.g., GitHub Pages, `npx serve docs`, or `python -m http.server --directory docs`). Everything except the Admin Refresh API works purely client-side.
- **Directly via `file://`:** Opening `docs/index.html` directly works for searching, filtering, sorting, pagination, and light/dark mode, and displays a dismissible banner noting that `config.json` cannot be loaded over `file://` (defaults are used instead).

## Configuration (`docs/config.json`)

Edit `docs/config.json` to customize startup options:

```json
{
  "loadImages": true,
  "enableServerModeAdminRefresh": true,
  "port": 3000,
  "concurrency": 5,
  "requestsPerSecond": 2
}
```

| Option | Type | Fallback Default | Description |
| --- | --- | --- | --- |
| `loadImages` | `boolean` | `false` | When `true`, renders inline thumbnails/videos (natural sizing up to `244×244`) and fanned 5-card previews for Item Bundles instead of text links. Media is lazily loaded only when scrolled into the viewport, with automatic fallback across Steam CDN hosts. |
| `enableServerModeAdminRefresh` | `boolean` | `false` | When `true` and running with the local server (`npm start`), shows an Admin Refresh popover button in the UI and enables `POST /api/refresh` to refresh `docs/data.js` from the browser with live progress and ETA. Automatically ignored on static hosts without the local server. |
| `port` | `number` | `3000` | Port used by the local server (`npm start`). |
| `concurrency` | `number` | `5` | Maximum number of concurrent in-flight HTTP requests when refreshing data from the Steam API. |
| `requestsPerSecond` | `number` | `2` | Proactive global rate limit (requests per second) enforced across all workers during a data refresh. |

If `docs/config.json` is absent or a field is omitted (or when opened over `file://`), the fallback default value above is used.

## Features

- **Live search & auto-load:** Results update automatically as you type (debounced) or change filters, and the first 100 results load automatically when the search field is blank.
- **Table & Card Grid views:** Defaults to Table view (with a sticky header and compact **Open in Shop** links) and includes a top-right toggle icon to switch to a responsive Card Grid view; your choice is saved in `localStorage`.
- **Filter & sort:** Filter by **Item Type** and sort by **Game**, **Item Name**, **Item Type**, **Cost**, **Date Created**, or **Date Updated** (ascending/descending).
- **Auto-pagination:** Loads results in chunks of 100 and automatically appends the next 100 as you scroll to the bottom (with a manual load-more fallback).
- **Session persistence:** Remembers your last search query and filter/sort selections in `sessionStorage` across reloads.
- **Light & dark mode:** Respects OS preference on first load, toggles cleanly between light and dark themes, and saves your choice in `localStorage`.
- **Responsive layout & sticky footer:** Mobile-friendly controls and layout with a compact sticky disclaimer footer at the bottom of the viewport.
- **Viewport-only media loading, bundle previews & CDN fallback:** When `loadImages` is enabled, images and videos only load once they enter the viewport, Item Bundles display a fanned preview of up to 5 items, legacy Steam CDN URLs automatically fall back to alternate Steam CDNs, and incomplete ghost items (missing both name and image) are filtered out.

## Refreshing search data

To rebuild `docs/data.js` with the latest Steam Points Shop catalog:

- **From the CLI:** Run `npm run refresh-data`. It scans all catalog index pages first to compute an accurate progress percentage and ETA, queries the Steam API using your configured `concurrency` and `requestsPerSecond` (with automatic retry/backoff on transient errors), skips ghost items missing both name and image, and writes `docs/data.js` atomically when complete so interrupted runs never corrupt existing data.
- **From the browser (Admin UI):** Ensure `"enableServerModeAdminRefresh": true` in `docs/config.json`, run `npm start`, click the refresh icon button next to the theme toggle, and click **Refresh Data**. Progress streams live in the popover via Server-Sent Events and automatically reconnects if you reload the page.
- **Alternative Steam-only cursor pagination:** `npm run refresh-data-recursive` queries Steam's `GetAppList/v2` and paginates `QueryRewardItems/v1` without scraping `steamcardexchange.net`.

## Running tests

```bash
npm test
```

_Note that data refresh scripts have primarily been tested on Windows._

# FAQ

## Why I can't find a particular item?

This can be due to, but not strictly limited to:

1. The item has been removed from the Points Shop.
2. The item is only available through the Steam Community Market. For example, the [Holiday Sale 2015 cookie emoticon](https://steamcommunity.com/market/listings/753/425280-%3A2015cookie%3A).
3. The data file in this repository has not been updated.
4. Something is wrong with your search text.

## Why aren't the cost of Item Bundles shown properly?

For some unknown reason, the Steam API data sets the cost of item bundles to 0, and it's generally easier to have the user find the item bundle's price on the specific app's Points Shop page rather than manually calculating the cost through data aggregation.

## Steam does has an official search function for the Points Shop. Why would I want to use this search tool?

The in-built Points Shop search function provided by Valve might be all you need but it is particularly limiting, ~~given that it will only search based on games that you currently own~~. Also, you need to be logged into Steam in order to use the in-built search function.

This tool aims to provide a more robust searching capability, particularly around finding individual items, with some basic sorting criteria.

If the in-built search mechanism for the Points Shop is improved such that it matches or supercedes what this tool has to offer, then this repository will mostly likely be archived and cease being hosted via GitHub Pages.

**7/12/2022 UPDATE**: Valve have refined the Points Shop searching mechanism such that it's now an *actual search bar* to find items of a particular type (e.g. backgrounds, avatars, etc.). It still has its odd quirks, such a search text containing a full stop sometimes returning items that neither have a dot in their names nor the games that they come from, but overall mostly usable.

# Disclaimer

This open source project is not endorsed by nor affiliated with Valve or Steam.
