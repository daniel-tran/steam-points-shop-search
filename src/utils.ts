import * as cheerio from 'cheerio';

export const API_RESPONSE_COUNT = 1000;

/** Generates configuration information to get Points Shop information from the Steam API.
 *
 * @param {string} responseData: HTML page data containing a list of apps and their ID numbers.
 * @param {string} urlPrefix: The base Steam API URL to query for app data.
 * @param {number} urlLimit: The max. number of apps to fit into one Steam API URL. In general, try to keep this below 440.
 * @param {string} idExtractionRegex: Regex that extracts the true app ID from the provided source value (first match only). Defaults to detecting all numbers.
 * @returns {Object} An object containing general info about each app, and the Steam API URL's to query.
 */
export function getConfigData(responseData: string, urlPrefix: string, urlLimit: number, idExtractionRegex: RegExp = /\d+/) {
    const parsedData = cheerio.load(responseData);
    parsedData.html();
    const options = parsedData('.btn-primary.p-2');
    const appNames = parsedData('.mr-2.tracking-wider.truncate.font-league-gothic');

    let output = {
        app: {},
        urls: [urlPrefix]
    };
    let urlCounter = 0;
    let urlIndex = 0;
    let appCounter = 0;
    // Extract all app id's with potential Points Shop items
    for (let i = 0; i < options.length; i++) {
      const rawAppId = options.eq(i).attr('href');
      let extractedAppId = '';
      if (rawAppId.length > 0) {
        // App ID is not empty, but may need to be extracted from a larger string, usually in the form of "index.php?gamepage-appid-..."
        if (idExtractionRegex) {
            extractedAppId = `${rawAppId}`.match(idExtractionRegex)?.[0];

            // The regex may result in some apps appearing multiple times, in which case only take the first instance.
            // This is a somewhat blind approach, but selecting the correct instance is not so trivial either, depending on the expression.
            if (!extractedAppId || `${extractedAppId}` in output['app']) {
                continue;
            }
        }
        output['app'][`${extractedAppId}`] = {
            'name': appNames.eq(appCounter).text(), // Lazily assign the next app, partly because the item comes from a different element tree
            'pointsShopUrl': `https://store.steampowered.com/points/shop/app/${extractedAppId}`
        };
        
        output['urls'][urlIndex] += `&appids[${urlCounter}]=${extractedAppId}`;
        urlCounter++;
        appCounter++;
        if (urlCounter >= urlLimit) {
            urlIndex++;
            output['urls'][urlIndex] = urlPrefix;
            urlCounter = 0;
            console.log(`Processed a full set of ${urlLimit} items.`);
        }
      }
    }
    
    // Omit the final entry, if the limit is a factor of the number of apps
    if (output['urls'][urlIndex] == urlPrefix) {
        output['urls'].pop();
    }
    return output;
}

const RETRYABLE_ERROR_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EPIPE', 'EAI_AGAIN']);

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export function formatDuration(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) {
        return 'calculating...';
    }
    const totalSeconds = Math.ceil(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
        return `${hours}h ${minutes}m ${seconds}s`;
    }
    if (minutes > 0) {
        return `${minutes}m ${seconds}s`;
    }
    return `${seconds}s`;
}

/** Token-interval rate limiter that paces request starts across concurrent workers. */
export class RateLimiter {
    private minIntervalMs: number;
    private nextAvailableTime: number = 0;
    private queue: Promise<void> = Promise.resolve();

    constructor(requestsPerSecond: number) {
        this.minIntervalMs = requestsPerSecond > 0 ? 1000 / requestsPerSecond : 0;
    }

    async wait(): Promise<void> {
        if (this.minIntervalMs <= 0) {
            return;
        }
        const task = this.queue.then(async () => {
            const now = Date.now();
            const waitMs = Math.max(0, this.nextAvailableTime - now);
            this.nextAvailableTime = Math.max(now, this.nextAvailableTime) + this.minIntervalMs;
            if (waitMs > 0) {
                await sleep(waitMs);
            }
        });
        this.queue = task.catch(() => {});
        return task;
    }
}

export interface ProcessConfigOptions {
    concurrency?: number;
    requestsPerSecond?: number;
    rateLimiter?: RateLimiter;
    onBatchComplete?: (info: {
        completed: number;
        total: number;
        itemsInBatch: number;
        failed: boolean;
    }) => void;
}

export async function getWithRetry(
    axiosInstance: any,
    url: string,
    maxRetries: number = 3,
    baseDelayMs: number = 1000,
    rateLimiter?: RateLimiter
) {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            if (rateLimiter) {
                await rateLimiter.wait();
            }
            return await axiosInstance.get(url);
        } catch (err: any) {
            const status = err?.response?.status;
            const isRetryable =
                RETRYABLE_ERROR_CODES.has(err?.code) ||
                status === 429 ||
                (typeof status === 'number' && status >= 500);

            if (!isRetryable || attempt === maxRetries) {
                console.error(`Request failed for ${url}:`, err);
                return undefined;
            }

            const delayMs = baseDelayMs * Math.pow(2, attempt);
            console.warn(`Transient error (${err?.code || status}) for ${url}. Retrying in ${delayMs}ms (attempt ${attempt + 1}/${maxRetries})...`);
            await sleep(delayMs);
        }
    }
    return undefined;
}

/** Returns the Steam API extraction result from a given configuration.
 *
 * @param {Object} axiosInstance: An Axios instance used to make web requests.
 * @param {Object} config: A configuration that was returned from `getConfigData()`.
 * @param {number|ProcessConfigOptions} optionsOrConcurrency: Concurrency limit or options object (concurrency, rate limit, progress callback).
 * @returns {Promise} A promise which returns an object containing Steam API data pertaining to the queried apps.
 */
export async function processConfigData(
    axiosInstance: any,
    config: any,
    optionsOrConcurrency: number | ProcessConfigOptions = {}
) {
    const options: ProcessConfigOptions =
        typeof optionsOrConcurrency === 'number'
            ? { concurrency: optionsOrConcurrency }
            : optionsOrConcurrency;

    const concurrency = options.concurrency ?? 5;
    const rateLimiter =
        options.rateLimiter ??
        (options.requestsPerSecond && options.requestsPerSecond > 0
            ? new RateLimiter(options.requestsPerSecond)
            : undefined);

    const urls: string[] = config['urls'] || [];
    const results: any[] = [];
    let nextIndex = 0;
    let completedCount = 0;

    async function worker() {
        while (nextIndex < urls.length) {
            const currentIndex = nextIndex++;
            const response = await getWithRetry(axiosInstance, urls[currentIndex], 3, 1000, rateLimiter);
            results[currentIndex] = response;
            completedCount++;
            if (options.onBatchComplete) {
                const definitions = response?.data?.response?.definitions;
                options.onBatchComplete({
                    completed: completedCount,
                    total: urls.length,
                    itemsInBatch: Array.isArray(definitions) ? definitions.length : 0,
                    failed: !response || !response.data || !response.data.response,
                });
            }
        }
    }

    const workerCount = Math.min(Math.max(1, concurrency), urls.length);
    const workers = [];
    for (let i = 0; i < workerCount; i++) {
        workers.push(worker());
    }
    await Promise.all(workers);

    let itemMapping = {};
    results.forEach(function(response) {
        if (!response || !response.data || !response.data.response) {
            return;
        }
        let endpointData = response.data.response;

        if (endpointData.total_count > endpointData.count) {
            console.warn(`WARNING! Pagination is required to access remaining data. Got ${endpointData.total_count} total items but only retrieved ${endpointData.count}.`);
            console.warn(`You can manually check this URL for any remaining data:\n${response.config.url}&cursor=${endpointData.next_cursor}`);
            if (endpointData.count > 0 && endpointData.total_count > API_RESPONSE_COUNT) {
                console.warn("WARNING! This is likely a true positive, you should check the URL in case data was actually missed");
            } else {
                console.log("This is likely a false positive, since the Steam API can pick up items from removed apps");
            }
        }

        if (endpointData.definitions) {
            endpointData.definitions.forEach(function(item) {
                const itemName = item.community_item_data.item_name; // This is more consistent than item_title, especially when for Item Bundles
                const imageUrl = getImageUrl(`${item.appid}`, getImageName(item.community_item_data, item.community_item_class), item.community_item_class);
                // Skip ghost non-bundle items that have neither a name nor an image
                if (item.community_item_class !== 0 && !(itemName && itemName.trim()) && !imageUrl) {
                    return;
                }
                // Initial item mapping setup when adding items to this app for the first time
                if (!itemMapping[`${item.appid}`]) {
                    itemMapping[`${item.appid}`] = {
                        'name': config['app'][`${item.appid}`]['name'],
                        'items': [],
                        'pointsShopUrl': config['app'][`${item.appid}`]['pointsShopUrl'],
                    };
                }
                // Add extra info about the app, since this is available from the response and discarding all this hard-earned data would be wasteful
                itemMapping[`${item.appid}`]['items'].push({
                    'name': itemName,
                    'itemType': getCommunityItemType(item.community_item_class),
                    'cost': item.point_cost,
                    'pointsShopUrl': getPointShopClusterUrl(itemMapping[`${item.appid}`]['pointsShopUrl'], item.community_item_class),
                    'imageUrl': imageUrl,
                    'createdAt': item.timestamp_created ?? 0,
                    'updatedAt': item.timestamp_updated ?? 0,
                });
            });
        }
    });

    return itemMapping;
}

function getCommunityItemType(itemClass: number) {
    switch(itemClass) {
        case 15: return 'Animated Avatar';
        case 14: return 'Avatar Frame';
        case 13: return 'Mini-Profile';
        case 11: return 'Animated Sticker';
        case 3: return 'Profile Background';
        case 4: return 'Emoticon';
        case 0: return 'Item Bundle';
        case 8: return 'Special Profile';
        case 16: return 'Steam Deck Keyboard';
        case 12: return 'Chat Effect';
        case 17: return 'Steam Startup Movie';
    }
    return '';
}

function getPointShopClusterUrl(pointsShopUrl: string, itemClass: number) {
    // Each app's Points Shop page can be subdivided into specific clusters so that only items
    // of a particular type are viewed. Not all clusters will normally be accessible through
    // the Points Shop UI for a given app, but their URL's will still lead to valid pages.
    let clusterUrl = `${pointsShopUrl}/cluster/`;
    switch(itemClass) {
        case 15: return `${clusterUrl}2`;
        case 14: return `${clusterUrl}3`;
        case 13: return `${clusterUrl}4`;
        case 11: return `${clusterUrl}6`;
        case 3: return `${clusterUrl}5`;
        case 4: return `${clusterUrl}7`;
        case 0: return `${clusterUrl}0`;
        case 8: return `${clusterUrl}1`;
        case 16: return `${clusterUrl}8`;
        case 12: return 'https://store.steampowered.com/points/shop/c/chateffects'; // Chat effects are currently bundled all on the same page
        case 17: return `${clusterUrl}9`;
    }
    return clusterUrl;
}

function getImageName(itemData: any, itemClass: number) {
    // The "animated" property is not completely reliable here, as it is set to false for Steam Startup Movies but they still have an
    // associated .webm file. Also, items will provide different animated formats depending on the item type
    // (e.g. Steam Startup Movies only have the .webm format, but Mini-Profile Backgrounds have .mp4 and .webm formats).
    if (itemData.item_movie_mp4) {
        return itemData.item_movie_mp4;
    } else if (itemData.item_movie_webm) {
        return itemData.item_movie_webm;
    } else if (itemData.animated && itemData.item_image_small && itemClass !== 16) {
        // Items can have an extension that isn't .gif and still be animated.
        // For Steam Deck Keyboards, the "animated" property is enabled but none of the images are actually
        // animated - in which case, the large image is more preferable in terms of visualisation.
        return itemData.item_image_small;
    }
    return itemData.item_image_large || itemData.item_image_small || '';
}

function getImageUrl(appId: string, imageNameWithExtension: string, itemClass: number) {
    if (!imageNameWithExtension) {
        return '';
    }
    switch(itemClass) {
        case 15:
        case 14:
        case 13:
        case 11:
        case 8:
        case 16:
        case 12:
        case 4:
        case 3: return `https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/${appId}/${imageNameWithExtension}`;
        case 17: return `https://shared.fastly.steamstatic.com/community_assets/images/items/${appId}/${imageNameWithExtension}`;
        case 0: return ''; // Item bundles reuse an existing image, which is not provided through the Steam API
    }
    return '';
}

/** Generates configuration information from the app list data from the Steam API GetAppList v2 endpoint.
 *
 * @param {Object[]} appList: A list of objects with the "appid" and "name" properties.
 * @returns {Object} An object containing general info about each app, and the Steam API URL's to query.
 */
export function getConfigDataFromAppList(appList: any) {
    let output = {
        app: {}
    };

    console.log(`Processing ${appList.length} apps.`);
    for (let i = 0; i < appList.length; i++) {
        let appid = appList[i].appid;
        output.app[`${appid}`] = {
            'name': appList[i].name,
            'pointsShopUrl': `https://store.steampowered.com/points/shop/app/${appid}`
        };
    }

    console.log('Config construction complete.');
    return output;
}

/** Returns the Steam API extraction result from a given configuration, accessing paginated data where necessary.
 *
 * @param {Object} axiosInstance: An Axios instance used to make web requests.
 * @param {Object} itemMapping: An object containing the cumulative result of each page of data from the Steam API.
 * @param {Object} config: A configuration that was returned from `getConfigDataFromAppList()`.
 * @param {string} baseUrl: The main endpoint URL being queried.
 * @param {string} cursor: A cursor used to view a specific page of data.
 * @returns {Promise} A promise which returns an object containing Steam API data.
 */
export function processConfigDataRecursive(axiosInstance: any, itemMapping: any, config: any, baseUrl: string, cursor: string) {
    const url = `${baseUrl}&cursor=${cursor}`;
    console.log(`Getting data from ${url}`);
    return Promise.resolve(axiosInstance.get(url))
                  .then(function(results){
                      let endpointData = results.data.response;

                      if (endpointData.count <= 0) {
                          return itemMapping;
                      }

                      endpointData.definitions.forEach(function(item) {
                          const itemName = item.community_item_data.item_name; // This is more consistent than item_title, especially when for Item Bundles
                          const imageUrl = getImageUrl(`${item.appid}`, getImageName(item.community_item_data, item.community_item_class), item.community_item_class);
                          // Skip ghost non-bundle items that have neither a name nor an image
                          if (item.community_item_class !== 0 && !(itemName && itemName.trim()) && !imageUrl) {
                              return;
                          }
                          // App ID did not show up in the list of apps from the Steam API, so use the ID as a fallback name
                          if (!config['app'][`${item.appid}`]) {
                              config['app'][`${item.appid}`] = {
                                  'name': `${item.appid}`,
                                  'pointsShopUrl': `https://store.steampowered.com/points/shop/app/${item.appid}`
                              };
                          }

                          // Initial item mapping setup when adding items to this app for the first time
                          if (!itemMapping[`${item.appid}`]) {
                              itemMapping[`${item.appid}`] = {
                                  'name': config['app'][`${item.appid}`]['name'],
                                  'items': [],
                                  'pointsShopUrl': config['app'][`${item.appid}`]['pointsShopUrl'],
                              };
                          }
                          // Add extra info about the app, since this is available from the response and discarding all this hard-earned data would be wasteful
                          itemMapping[`${item.appid}`]['items'].push({
                              'name': itemName,
                              'itemType': getCommunityItemType(item.community_item_class),
                              'cost': item.point_cost,
                              'pointsShopUrl': getPointShopClusterUrl(itemMapping[`${item.appid}`]['pointsShopUrl'], item.community_item_class),
                              'imageUrl': imageUrl,
                              'createdAt': item.timestamp_created ?? 0,
                              'updatedAt': item.timestamp_updated ?? 0,
                          });
                      });

                      return processConfigDataRecursive(axiosInstance, itemMapping, config, baseUrl, encodeURIComponent(endpointData.next_cursor));
                  })
                  .catch(console.error); // Error handling
}
