import { fireEvent, getByText } from '@testing-library/dom'; // Available matchers: https://testing-library.com/docs/react-testing-library/cheatsheet/
import '@testing-library/jest-dom/extend-expect'; // Available querying interfaces: https://github.com/testing-library/jest-dom#table-of-contents
import { JSDOM } from 'jsdom';
import fs from 'fs';
import path from 'path';

// This file is largely based on the experimental work done by Tyler Hawkins
// which attempts to unit test a static HTML file using modern testing mechanisms.
// See https://github.com/thawkin3/dom-testing-demo

const html = fs.readFileSync(path.resolve(__dirname, '../docs/index.html'), 'utf8');
let jsdom;
let container;

describe('Frontend tests', () => {
    beforeEach(() => {
        // Need to load the page 'dangerously' so that the JavaScript is loaded as well.
        // Since the page isn't loading any third party scripts and such, this should be negligible.
        jsdom = new JSDOM(html, { runScripts: 'dangerously' });
        container = jsdom.window.document.body;

        // App data has to be attached to the global scope of the mocked DOM so that the JavaScript can access it.
        // Using the Jest global variables means that the data is only available in the tests and not the page itself.
        jsdom.window.globalThis.APPDATA = {
            1435780: {
                name: 'Farm Frenzy Refreshed',
                pointsShopUrl: 'https://store.steampowered.com/points/shop/app/1435780',
                items: [
                    {
                        cost: '1000',
                        imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/1435780/16ec12fb558bbab583f664547894281bda9d0958.png',
                        itemType: 'Animated Sticker',
                        name: 'Ducky Quack',
                        pointsShopUrl: 'https://store.steampowered.com/points/shop/app/1435780/cluster/6',
                        createdAt: 1625205994,
                        updatedAt: 1626057643
                    }
                ]
            },
            440: {
                name: 'Team Fortress 2',
                pointsShopUrl: 'https://store.steampowered.com/points/shop/app/440',
                items: [
                    {
                        cost: '100',
                        imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/440/0b10791bf70f6044627abea9e839ca65bed68bb3.png',
                        itemType: 'Emoticon',
                        name: ':sticky:',
                        pointsShopUrl: 'https://store.steampowered.com/points/shop/app/440/cluster/7',
                        createdAt: 1590000000,
                        updatedAt: 1700000000
                    }
                ]
            }
        };
    });

    function search(searchText: string) {
        container.querySelector('#searchInput').value = searchText;
        fireEvent.click(getByText(container, 'Search'));
    }

    test('should render key page components', () => {
       expect(container.querySelector('#searchInput')).not.toBeNull();
       expect(getByText(container, 'Search')).toBeInTheDocument();
       expect(container.querySelector('#searchMode')).not.toBeNull();
       expect(container.querySelector('#sortMode')).not.toBeNull();
       expect(container.querySelector('#orderMode')).not.toBeNull();
    });

    describe('Valid search text', () => {
        test('should perform basic search', () => {
            search('quack');
            // Expect the header row with a single item match
            expect(container.querySelectorAll('tr').length).toBe(2);
            expect(getByText(container, 'Farm Frenzy Refreshed')).toBeInTheDocument();
        });

        test('should perform search with preserved padded whitespace', () => {
            search('cky ');
            // A valid use case is searching for an item where only one of the words in the name
            // is known. Thus, a user may want to search for said word followed by whitespace
            // to limit results to only items whose names are composed of multiple words.
            expect(container.querySelectorAll('tr').length).toBe(2);
            expect(getByText(container, 'Farm Frenzy Refreshed')).toBeInTheDocument();
        });

        test('should perform search with multiple matches', () => {
            search('ck');
            // Expect the header row with more item matches
            expect(container.querySelectorAll('tr').length).toBe(3);
            expect(getByText(container, 'Farm Frenzy Refreshed')).toBeInTheDocument();
            expect(getByText(container, 'Team Fortress 2')).toBeInTheDocument();
        });

        test('should perform search without results', () => {
            search('♠♦♥♣');
            // Expect the header row only, but not to be confused with an invalid search
            expect(container.querySelectorAll('tr').length).toBe(1);
            expect(container.querySelector('#searchValidationError')).not.toBeVisible();
        });
        test('should return matching results on blank search and respect type filter', () => {
            search('');
            expect(container.querySelector('#searchValidationError')).not.toBeVisible();
            expect(container.querySelectorAll('tr').length).toBe(3);

            container.querySelector('#typeFilter').value = 'Emoticon';
            search('   ');
            expect(container.querySelector('#searchValidationError')).not.toBeVisible();
            expect(container.querySelectorAll('tr').length).toBe(2);
            expect(container.querySelectorAll('tr')[1].cells[3].innerText).toEqual('Emoticon');
        });

        test('should auto-paginate results in chunks of 100 when scrolling to bottom', () => {
            const manyItems = [];
            for (let i = 0; i < 150; i++) {
                manyItems.push({
                    cost: '100',
                    imageUrl: '',
                    itemType: 'Emoticon',
                    name: `Item ${String(i).padStart(4, '0')}`,
                    pointsShopUrl: 'https://store.steampowered.com/points/shop/app/777/cluster/7'
                });
            }
            jsdom.window.globalThis.APPDATA = {
                777: {
                    name: 'Big Game',
                    pointsShopUrl: 'https://store.steampowered.com/points/shop/app/777',
                    items: manyItems
                }
            };

            search('');
            // Header row + first 100 items
            expect(container.querySelectorAll('tr').length).toBe(101);
            expect(container.querySelector('#resultsBarTop')).toHaveTextContent('Showing 1–100 of 150 results');

            jsdom.window.loadNextPage();
            // Header row + all 150 items appended
            expect(container.querySelectorAll('tr').length).toBe(151);
            expect(container.querySelector('#resultsBarBottom')).toHaveTextContent('All 150 results loaded.');
        });
    });

    describe('Invalid search text', () => {
        function expectInvalidSearch() {
           expect(container.querySelector('#searchValidationError')).toBeVisible();
        }

        test('should prevent unreasonably short search text', () => {
           search('o');
           expectInvalidSearch();
        });

        test('should prevent unreasonably long search text', () => {
           search('o'.repeat(256));
           expectInvalidSearch();
        });
    });

    describe('Search options', () => {
        function setSearchMode(sortMode: string) {
            container.querySelector('#searchMode').value = sortMode;
        }

        test('should perform search by item name', () => {
            setSearchMode('itemName');
            search('STICK');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(2);
            expect(rows[1].cells[2].innerText).toEqual(':sticky:');
        });

        test('should perform search by app name', () => {
            setSearchMode('appName');
            search('Team');
            // Expect the header row with a single item match
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(2);
            expect(rows[1].cells[0]).toHaveTextContent('Team Fortress 2');
        });
    });

    describe('Sort options', () => {
        function setSortMode(sortMode: string) {
            container.querySelector('#sortMode').value = sortMode;
        }

        test('should sort results by cost', () => {
            setSortMode('itemCost');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            // Expect the cheapest items to be listed first
            expect(rows[1].cells[4].innerText).toEqual('100');
            expect(rows[2].cells[4].innerText).toEqual('1000');
        });

        test('should sort results by item type', () => {
            setSortMode('itemType');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            expect(rows[1].cells[3].innerText).toEqual('Animated Sticker');
            expect(rows[2].cells[3].innerText).toEqual('Emoticon');
        });

        test('should sort results by item name', () => {
            setSortMode('itemName');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            // Emoticons always start with a colon, so they should always appear first
            expect(rows[1].cells[2].innerText).toEqual(':sticky:');
            expect(rows[2].cells[2].innerText).toEqual('Ducky Quack');
        });

        test('should sort results by app name', () => {
            setSortMode('appName');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            expect(rows[1].cells[0]).toHaveTextContent('Farm Frenzy Refreshed');
            expect(rows[2].cells[0]).toHaveTextContent('Team Fortress 2');
        });

        test('should sort results by date created', () => {
            setSortMode('createdAt');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            expect(rows[1].cells.length).toBe(6);
            expect(rows[1].cells[2].innerText).toEqual(':sticky:');
            expect(rows[2].cells[2].innerText).toEqual('Ducky Quack');
        });

        test('should sort results by date updated', () => {
            setSortMode('updatedAt');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            expect(rows[1].cells[2].innerText).toEqual('Ducky Quack');
            expect(rows[2].cells[2].innerText).toEqual(':sticky:');
        });
    });

    describe('Sort options', () => {
        function setOrderMode(orderMode: string) {
            container.querySelector('#orderMode').value = orderMode;
        }

        test('should order results in ASC mode', () => {
            setOrderMode('ascending');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            expect(rows[1].cells[2].innerText).toEqual(':sticky:');
            expect(rows[2].cells[2].innerText).toEqual('Ducky Quack');
        });

        test('should order results in DESC mode', () => {
            setOrderMode('descending');
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(3);
            expect(rows[1].cells[2].innerText).toEqual('Ducky Quack');
            expect(rows[2].cells[2].innerText).toEqual(':sticky:');
        });
    });

    describe('Theme button', () => {
        test('should switch from light to dark theme and back again', () => {
            fireEvent.click(container.querySelector('#themeButton'));
            expect(container.parentElement.className).toEqual('theme-dark');
            expect(container.parentElement.getAttribute('data-theme')).toEqual('dark');

            fireEvent.click(container.querySelector('#themeButton'));
            expect(container.parentElement.className).toEqual('theme-light');
            expect(container.parentElement.getAttribute('data-theme')).toEqual('light');
        });
    });

    describe('View mode toggle', () => {
        test('should default to table view and toggle to grid view and back', () => {
            const table = container.querySelector('#searchResultsTable');
            const toggleButton = container.querySelector('#viewModeButton');
            expect(table).toHaveClass('view-table');
            expect(table).not.toHaveClass('view-grid');

            fireEvent.click(toggleButton);
            expect(table).toHaveClass('view-grid');
            expect(table).not.toHaveClass('view-table');

            fireEvent.click(toggleButton);
            expect(table).toHaveClass('view-table');
            expect(table).not.toHaveClass('view-grid');
        });
    });

    describe('Scroll to top button', () => {
        test('should show scroll-to-top button when scrolled down and smooth scroll on click', () => {
            const btn = container.querySelector('#scrollToTopButton');
            expect(btn).not.toHaveClass('is-visible');

            Object.defineProperty(jsdom.window, 'scrollY', { value: 300, configurable: true });
            jsdom.window.updateScrollToTopVisibility();
            expect(btn).toHaveClass('is-visible');

            jsdom.window.scrollTo = jest.fn();
            fireEvent.click(btn);
            expect(jsdom.window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

            Object.defineProperty(jsdom.window, 'scrollY', { value: 0, configurable: true });
            jsdom.window.updateScrollToTopVisibility();
            expect(btn).not.toHaveClass('is-visible');
        });
    });

    describe('Config file (config.json)', () => {
        test('should render text links instead of images by default', () => {
            search('quack');
            const mediaCell = container.querySelectorAll('tr')[1].cells[1];
            expect(mediaCell.querySelector('img')).toBeNull();
            expect(mediaCell.querySelector('video')).toBeNull();
            expect(mediaCell).toHaveTextContent('View "Ducky Quack"');
        });

        test('should load images when config.json sets loadImages to true', async () => {
            jsdom.window.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ loadImages: true })
            });

            await jsdom.window.loadConfig();
            expect(jsdom.window.fetch).toHaveBeenCalledWith('config.json');

            search('quack');
            const mediaCell = container.querySelectorAll('tr')[1].cells[1];
            const img = mediaCell.querySelector('img');
            expect(img).not.toBeNull();
            expect(img.getAttribute('src')).toEqual('https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/1435780/16ec12fb558bbab583f664547894281bda9d0958.png');
            expect(mediaCell.querySelector('a').getAttribute('href')).toEqual(img.getAttribute('src'));
        });

        test('should render video element for mp4/webm items when loadImages is true', async () => {
            jsdom.window.globalThis.APPDATA[999] = {
                name: 'Video Game',
                pointsShopUrl: 'https://store.steampowered.com/points/shop/app/999',
                items: [
                    {
                        cost: '2000',
                        imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/999/bg.webm',
                        itemType: 'Mini-Profile',
                        name: 'Animated BG',
                        pointsShopUrl: 'https://store.steampowered.com/points/shop/app/999/cluster/4'
                    }
                ]
            };
            jsdom.window.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ loadImages: true })
            });

            await jsdom.window.loadConfig();
            search('Animated BG');
            const mediaCell = container.querySelectorAll('tr')[1].cells[1];
            const video = mediaCell.querySelector('video');
            expect(video).not.toBeNull();
            expect(video.getAttribute('src')).toEqual('https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/999/bg.webm');
        });

        test('should defer loading images until they enter the viewport when IntersectionObserver is available', async () => {
            let observerCallback: any;
            const observed: any[] = [];
            jsdom.window.IntersectionObserver = jest.fn().mockImplementation((cb: any) => {
                observerCallback = cb;
                return {
                    observe: (el: any) => observed.push(el),
                    unobserve: jest.fn(),
                    disconnect: jest.fn()
                };
            });
            jsdom.window.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ loadImages: true })
            });

            await jsdom.window.loadConfig();
            search('quack');
            const img = container.querySelectorAll('tr')[1].cells[1].querySelector('img');
            expect(img.getAttribute('loading')).toEqual('lazy');
            expect(img.getAttribute('src')).toBeNull();
            expect(img.getAttribute('data-src')).toContain('16ec12fb558bbab583f664547894281bda9d0958.png');
            expect(observed).toContain(img);

            // Simulate entering the viewport
            observerCallback([{ isIntersecting: true, target: img }], { unobserve: jest.fn() });
            expect(img.getAttribute('src')).toContain('16ec12fb558bbab583f664547894281bda9d0958.png');
            expect(img.getAttribute('data-src')).toBeNull();
        });

        test('should fall back across Steam CDN hosts when an image fails to load', async () => {
            jsdom.window.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ loadImages: true })
            });

            await jsdom.window.loadConfig();
            search('quack');
            const img = container.querySelectorAll('tr')[1].cells[1].querySelector('img');
            expect(img.getAttribute('src')).toEqual('https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/1435780/16ec12fb558bbab583f664547894281bda9d0958.png');

            jsdom.window.handleMediaError(img);
            expect(img.getAttribute('src')).toEqual('https://shared.fastly.steamstatic.com/community_assets/images/items/1435780/16ec12fb558bbab583f664547894281bda9d0958.png');
            expect(img.parentElement.getAttribute('href')).toEqual('https://shared.fastly.steamstatic.com/community_assets/images/items/1435780/16ec12fb558bbab583f664547894281bda9d0958.png');
        });

        test('should render a fan of up to 5 item images for Item Bundles when loadImages is true', async () => {
            jsdom.window.globalThis.APPDATA[998] = {
                name: 'Bundle Game',
                pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998',
                items: [
                    {
                        cost: '5000',
                        imageUrl: '',
                        itemType: 'Item Bundle',
                        name: 'Starter Bundle',
                        pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/0'
                    },
                    { cost: '100', imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/998/1.png', itemType: 'Emoticon', name: ':1:', pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/7' },
                    { cost: '100', imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/998/2.png', itemType: 'Emoticon', name: ':2:', pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/7' },
                    { cost: '100', imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/998/3.png', itemType: 'Emoticon', name: ':3:', pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/7' },
                    { cost: '100', imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/998/4.png', itemType: 'Emoticon', name: ':4:', pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/7' },
                    { cost: '500', imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/998/5.jpg', itemType: 'Profile Background', name: 'BG 5', pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/5' },
                    { cost: '500', imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/998/6.jpg', itemType: 'Profile Background', name: 'BG 6', pointsShopUrl: 'https://store.steampowered.com/points/shop/app/998/cluster/5' }
                ]
            };
            jsdom.window.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ loadImages: true })
            });

            await jsdom.window.loadConfig();
            search('Starter Bundle');
            const mediaCell = container.querySelectorAll('tr')[1].cells[1];
            const fan = mediaCell.querySelector('a.bundle-fan');
            expect(fan).not.toBeNull();
            expect(fan.getAttribute('href')).toEqual('https://store.steampowered.com/points/shop/app/998/cluster/0');
            expect(fan.querySelectorAll('img.bundle-fan-card').length).toBe(5);
        });

        test('should fall back to default when config.json is missing or fetch fails', async () => {
            jsdom.window.fetch = jest.fn().mockResolvedValue({ ok: false });
            await jsdom.window.loadConfig();

            search('quack');
            const mediaCell = container.querySelectorAll('tr')[1].cells[1];
            expect(mediaCell.querySelector('img')).toBeNull();
            expect(mediaCell).toHaveTextContent('View "Ducky Quack"');

            jsdom.window.fetch = jest.fn().mockRejectedValue(new Error('Network error'));
            await jsdom.window.loadConfig();

            search('quack');
            expect(container.querySelectorAll('tr')[1].cells[1].querySelector('img')).toBeNull();
        });

        test('should hide admin refresh panel by default and toggle popover when enableServerModeAdminRefresh is true', async () => {
            expect(container.querySelector('#adminRefreshPanel')).not.toBeVisible();

            jsdom.window.fetch = jest.fn().mockImplementation((url: string) => {
                if (url === 'config.json') {
                    return Promise.resolve({
                        ok: true,
                        json: async () => ({ enableServerModeAdminRefresh: true })
                    });
                }
                return Promise.resolve({
                    ok: true,
                    json: async () => ({ running: false, phase: 'idle', percent: 0, message: 'Idle' })
                });
            });

            await jsdom.window.loadConfig();
            expect(container.querySelector('#adminRefreshPanel')).toBeVisible();
            expect(container.querySelector('#adminRefreshPopover')).not.toHaveClass('is-open');

            fireEvent.click(container.querySelector('#adminRefreshToggleButton'));
            expect(container.querySelector('#adminRefreshPopover')).toHaveClass('is-open');

            fireEvent.click(container.querySelector('#adminRefreshToggleButton'));
            expect(container.querySelector('#adminRefreshPopover')).not.toHaveClass('is-open');
        });

        test('should ignore enableServerModeAdminRefresh when the local server is not running', async () => {
            jsdom.window.fetch = jest.fn().mockImplementation((url: string) => {
                if (url === 'config.json') {
                    return Promise.resolve({
                        ok: true,
                        json: async () => ({ enableServerModeAdminRefresh: true })
                    });
                }
                return Promise.resolve({ ok: false, status: 404 });
            });

            await jsdom.window.loadConfig();
            expect(container.querySelector('#adminRefreshPanel')).not.toBeVisible();
        });

        test('should skip calling /api/refresh/status on github.io static hosting', async () => {
            const ghDom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.github.io/steam-points-shop-search/' });
            ghDom.window.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({ enableServerModeAdminRefresh: true })
            });

            await ghDom.window.loadConfig();
            expect(ghDom.window.fetch).toHaveBeenCalledWith('config.json');
            expect(ghDom.window.fetch).not.toHaveBeenCalledWith('/api/refresh/status');
            expect(ghDom.window.document.querySelector('#adminRefreshPanel')).not.toBeVisible();
        });

        test('should filter out ghost non-bundle items with missing name and image', () => {
            jsdom.window.globalThis.APPDATA[252670] = {
                name: 'Nihilumbra',
                pointsShopUrl: 'https://store.steampowered.com/points/shop/app/252670',
                items: [
                    {
                        cost: '500',
                        imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/252670/undefined',
                        itemType: 'Profile Background',
                        name: '',
                        pointsShopUrl: 'https://store.steampowered.com/points/shop/app/252670/cluster/5'
                    },
                    {
                        cost: '500',
                        imageUrl: 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/items/252670/valid.jpg',
                        itemType: 'Profile Background',
                        name: '',
                        pointsShopUrl: 'https://store.steampowered.com/points/shop/app/252670/cluster/5'
                    }
                ]
            };

            search('');
            const rows = Array.from(container.querySelectorAll('tbody tr'));
            const nihilumbraRows = rows.filter((r: any) => r.getAttribute('data-app-id') === '252670');
            expect(nihilumbraRows.length).toBe(1);
            expect((nihilumbraRows[0] as any).getAttribute('data-image-url')).toContain('valid.jpg');
        });

        test('should filter search results by item type', () => {
            container.querySelector('#typeFilter').value = 'Emoticon';
            search('ck');
            const rows = container.querySelectorAll('tr');
            expect(rows.length).toBe(2);
            expect(rows[1].cells[2].innerText).toEqual(':sticky:');
            expect(rows[1].cells[3].innerText).toEqual('Emoticon');
        });

        test('should save and restore search text and filters via sessionStorage', () => {
            const store: Record<string, string> = {};
            Object.defineProperty(jsdom.window, 'sessionStorage', {
                value: {
                    getItem: (k: string) => store[k] ?? null,
                    setItem: (k: string, v: string) => { store[k] = v; }
                },
                configurable: true
            });

            container.querySelector('#searchMode').value = 'appName';
            container.querySelector('#typeFilter').value = 'Emoticon';
            container.querySelector('#sortMode').value = 'itemCost';
            container.querySelector('#orderMode').value = 'descending';
            search('Team');

            // Reset inputs to defaults and restore from sessionStorage
            container.querySelector('#searchInput').value = '';
            container.querySelector('#searchMode').value = 'itemName';
            container.querySelector('#typeFilter').value = '';
            container.querySelector('#sortMode').value = 'itemName';
            container.querySelector('#orderMode').value = 'ascending';

            jsdom.window.restoreSearchState();

            expect(container.querySelector('#searchInput').value).toEqual('Team');
            expect(container.querySelector('#searchMode').value).toEqual('appName');
            expect(container.querySelector('#typeFilter').value).toEqual('Emoticon');
            expect(container.querySelector('#sortMode').value).toEqual('itemCost');
            expect(container.querySelector('#orderMode').value).toEqual('descending');
            expect(container.querySelectorAll('tr').length).toBe(2);
        });

        test('should load initial results on startup even when sessionStorage is empty', () => {
            jsdom.window.restoreSearchState();
            expect(container.querySelectorAll('tr').length).toBe(3);
            expect(container.querySelector('#searchResultsTable')).toBeVisible();
        });

        test('should auto-search when input text changes without clicking Search', () => {
            jest.useFakeTimers();
            const input = container.querySelector('#searchInput');
            input.value = 'quack';
            fireEvent.input(input);
            jest.advanceTimersByTime(250);

            expect(container.querySelectorAll('tr').length).toBe(2);
            expect(getByText(container, 'Farm Frenzy Refreshed')).toBeInTheDocument();
            jest.useRealTimers();
        });

        test('should render live refresh progress, details, and ETA', () => {
            container.querySelector('#adminRefreshPanel').style.display = 'inline-block';
            jsdom.window.toggleAdminRefreshPopover(true);
            jsdom.window.updateRefreshStatusUI({
                running: true,
                phase: 'fetching_steam',
                percent: 42.5,
                message: 'Fetching Steam API batch 42/100',
                pagesCompleted: 11,
                pagesTotal: 11,
                batchesCompleted: 42,
                batchesTotal: 100,
                itemsCollected: 12345,
                failedBatches: 1,
                elapsedMs: 25000,
                etaMs: 35000
            });

            expect(container.querySelector('#refreshStatusBox')).toBeVisible();
            expect(container.querySelector('#refreshProgressBar').value).toEqual(42.5);
            expect(container.querySelector('#refreshStatusMessage').innerText).toContain('[42.5%] Fetching Steam API batch 42/100');
            expect(container.querySelector('#refreshStatusDetails').innerText).toContain('Batches: 42/100');
            expect(container.querySelector('#refreshStatusDetails').innerText).toContain('ETA: ~35s');
            expect(container.querySelector('#refreshDataButton').disabled).toBe(true);
        });
    });
});
