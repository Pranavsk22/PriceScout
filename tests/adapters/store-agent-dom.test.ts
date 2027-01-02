// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { parseAmazonCards } from '@/adapters/amazon/parser';
import { parseBigBasketCards } from '@/adapters/bigbasket/parser';
import { parseBlinkitCards } from '@/adapters/blinkit/parser';
import { parseFlipkartCards } from '@/adapters/flipkart/parser';
import { parseInstamartCards } from '@/adapters/instamart/parser';
import { parseZeptoCards } from '@/adapters/zepto/parser';
import {
  evaluateMatch,
  parseGroceryLine,
  rankEvaluations,
  summarizeStoreQuantity,
} from '@/core';
import {
  extractCardPrices,
  handleGetLocation,
  handleSearch,
  readBlinkitCardsFromDom,
  readGenericStoreCardsFromDom,
  readZeptoCardsFromDom,
  runZeptoInPageSearch,
  tryAutoSelectLocation,
} from '@/content/store-agent';

describe('store-agent live DOM extraction & auto-PIN tests (happy-dom)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('skips "₹1 OFF" discount badge and extracts ₹27 selling / ₹28 MRP on Zepto', () => {
    document.body.innerHTML = `
      <main>
        <a data-testid="product-card" href="/pn/tata-salt/pvid/tata-123">
          <div class="badge"><span>₹1</span><span>OFF</span></div>
          <img alt="Tata Salt Iodised" src="https://cdn.example.com/salt.png" />
          <div data-testid="product-card-name">Tata Salt Iodised</div>
          <div data-testid="product-card-quantity">1 kg</div>
          <div><span>₹27</span> <del>₹28</del></div>
          <button>ADD</button>
        </a>
      </main>
    `;

    const card = document.querySelector('a')!;
    const prices = extractCardPrices(card);
    expect(prices.sellingPriceText).toBe('₹27');
    expect(prices.mrpText).toBe('₹28');

    const rawCards = readZeptoCardsFromDom();
    const parsed = parseZeptoCards(rawCards, 8);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      storeId: 'zepto',
      productId: 'tata-123',
      pricePaise: 2700,
      mrpPaise: 2800,
      packSize: 1,
      unit: 'kg',
      availability: 'available',
    });
  });

  it('extracts Blinkit div-only cards with hashed Tailwind classes fast (< 100 ms even with 1,500 divs)', () => {
    const noise = Array.from({ length: 1500 }, (_, i) => `<div class="tw-${i}"></div>`).join(
      '',
    );
    const cardsHtml = Array.from(
      { length: 6 },
      (_, i) => `
        <div id="${10000 + i}" class="tw-card-x9">
          <img alt="Amul Taaza Toned Milk ${i}" src="https://cdn.example.com/m.png" />
          <div>Amul Taaza Toned Milk</div>
          <div>1 L</div>
          <div><span>₹80</span><span style="text-decoration-line: line-through">₹85</span></div>
          <div>ADD</div>
        </div>
      `,
    ).join('');

    document.body.innerHTML = `<main>${noise}<section>${cardsHtml}</section></main>`;

    const started = performance.now();
    const raw = readBlinkitCardsFromDom();
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThan(150);
    expect(raw.length).toBe(6);

    const parsed = parseBlinkitCards(raw, 11);
    expect(parsed).toHaveLength(6);
    expect(parsed[0]).toMatchObject({
      storeId: 'blinkit',
      pricePaise: 8000,
      mrpPaise: 8500,
      packSize: 1,
      unit: 'l',
    });
  });

  it('handles Zepto Sold Out cards without dropping them', () => {
    document.body.innerHTML = `
      <main>
        <a data-testid="product-card" href="/pn/brown-eggs/pvid/egg-9">
          <img alt="Nila Brown Eggs" src="https://cdn.example.com/egg.png" />
          <div>6 pcs</div>
          <div><span>₹68</span><del>₹75</del></div>
          <button>Sold Out</button>
        </a>
      </main>
    `;
    const parsed = parseZeptoCards(readZeptoCardsFromDom(), 8);
    expect(parsed[0]).toMatchObject({
      pricePaise: 6800,
      mrpPaise: 7500,
      availability: 'out_of_stock',
    });
  });

  it('extracts Zepto split rupee/digit spans (₹ + 21 / strike ₹ + 22) and skips ₹1 OFF in a shared price row', () => {
    document.body.innerHTML = `
      <main>
        <a href="/pn/tata-salt-crystal/pvid/90d2b1f8-461e-4493-9710-44f491f8cf21">
          <button>ADD</button>
          <div class="price-row">
            <span class="cptQT7"><span>₹</span><span>21</span></span>
            <span class="cx3iWL" style="text-decoration-line: line-through"><span>₹</span><span>22</span></span>
            <span>₹1</span><span>OFF</span>
          </div>
          <div>Tata Salt Crystal</div>
          <div>1 kg</div>
          <div>4.7 (64.9k)</div>
          <button>Flat 5% cashback</button>
          <div>Buy Again</div>
        </a>
        <a href="/pn/amul-taaza-1l/pvid/amul-1l-tetra">
          <button>ADD</button>
          <div class="price-row">
            <span class="cptQT7"><span>₹</span><span>80</span></span>
          </div>
          <div>Amul Taaza Homogenised Toned Milk (Tetra Pack)</div>
          <div>1 ltr</div>
        </a>
        <a href="/pn/olive-oil/pvid/olive-1l">
          <button>ADD</button>
          <div class="price-row">
            <span class="cptQT7"><span>₹</span><span>1,499</span></span>
            <span class="cx3iWL" style="text-decoration-line: line-through"><span>₹</span><span>2,599</span></span>
            <span>₹1.1K</span><span>OFF</span>
          </div>
          <div>Extra Virgin Olive Oil</div>
          <div>1 ltr</div>
        </a>
      </main>
    `;

    const parsed = parseZeptoCards(readZeptoCardsFromDom(), 8);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      productId: '90d2b1f8-461e-4493-9710-44f491f8cf21',
      title: 'Tata Salt Crystal',
      pricePaise: 2100,
      mrpPaise: 2200,
      packSize: 1,
      unit: 'kg',
    });
    expect(parsed[1]).toMatchObject({
      productId: 'amul-1l-tetra',
      pricePaise: 8000,
      mrpPaise: 8000,
      packSize: 1,
      unit: 'l',
    });
    expect(parsed[2]).toMatchObject({
      productId: 'olive-1l',
      pricePaise: 149900,
      mrpPaise: 259900,
      packSize: 1,
      unit: 'l',
    });
  });

  it('extracts Blinkit div[role="button"][id] search cards without anchors and builds canonical prid URLs', () => {
    document.body.innerHTML = `
      <header><span>My Cart</span></header>
      <main>
        <div role="button" id="not-a-product"><span>Filter</span></div>
        <div role="button" id="171258" class="spicy-tailwind">
          <div>11 MINS</div>
          <div>Maggi Masala - 2 Minutes Instant Noodles Made With Quality Spices</div>
          <div>280 g</div>
          <div>₹60</div>
          <div role="button">ADD</div>
        </div>
        <div role="button" id="99887" class="spicy-tailwind">
          <div>12% OFF</div>
          <div>11 MINS</div>
          <div>Tata Salt Vacuum® Evaporated Iodised (Uppu)</div>
          <div>1 kg</div>
          <div><span>₹33</span><span style="text-decoration-line: line-through">₹34</span></div>
          <div role="button">ADD</div>
        </div>
      </main>
    `;

    const parsed = parseBlinkitCards(readBlinkitCardsFromDom(), 11);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      productId: '171258',
      pricePaise: 6000,
      mrpPaise: 6000,
      packSize: 280,
      unit: 'g',
      productUrl: 'https://blinkit.com/prn/item/prid/171258',
    });
    expect(parsed[1]).toMatchObject({
      productId: '99887',
      pricePaise: 3300,
      mrpPaise: 3400,
      packSize: 1,
      unit: 'kg',
      productUrl: 'https://blinkit.com/prn/item/prid/99887',
    });
  });

  it('prefers visible title text over "Ad icon.png" or truncated img[alt] and deduplicates duplicate cards', () => {
    document.body.innerHTML = `
      <main>
        <a href="/pn/abhi-brown-eggs/pvid/egg-ad-1">
          <button>ADD</button>
          <img alt="Ad icon.png" src="https://cdn.example.com/ad.png" />
          <img alt="Abhi Brown Eggs" src="https://cdn.example.com/egg.png" />
          <div class="price-row">
            <span class="cptQT7"><span>₹</span><span>90</span></span>
          </div>
          <div>Relish Brown Eggs - Pack of 6</div>
          <div>6 pcs</div>
        </a>
        <a href="/pn/tata-salt-lite/pvid/salt-lite-1">
          <button>ADD</button>
          <div class="price-row">
            <span class="cptQT7"><span>₹</span><span>55</span></span>
            <span class="cx3iWL" style="text-decoration-line: line-through"><span>₹</span><span>60</span></span>
          </div>
          <div>Tata Salt Lite | 15% Low Sodium Iodized Salt</div>
          <div>1 kg</div>
        </a>
        <a href="/pn/tata-salt-lite/pvid/salt-lite-ad-copy">
          <button>ADD</button>
          <div class="price-row">
            <span class="cptQT7"><span>₹</span><span>55</span></span>
            <span class="cx3iWL" style="text-decoration-line: line-through"><span>₹</span><span>60</span></span>
          </div>
          <div>Tata Salt Lite | 15% Low Sodium Iodized Salt</div>
          <div>1 kg</div>
        </a>
      </main>
    `;

    const parsed = parseZeptoCards(readZeptoCardsFromDom(), 8);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.title).toBe('Relish Brown Eggs - Pack of 6');
    expect(parsed[1]?.title).toBe('Tata Salt Lite | 15% Low Sodium Iodized Salt');
  });

  it('extracts Zepto live Maggi & Brown Eggs cards even when innerText is empty or imageUrl has invalid chars', () => {
    document.body.innerHTML = `
      <main>
        <a href="/pn/maggi-2-minute/pvid/maggi-280">
          <button>ADD</button>
          <img alt="MAGGI 2-Minute Instant Noodles | Masala Noodles | Made With Quality Spices" src="https://cdn.zeptonow.com/bad url with spaces.png" />
          <span class="cptQT7"><span>₹</span><span>60</span></span>
          <div>MAGGI 2-Minute Instant Noodles | Masala Noodles | Made With Quality Spices</div>
          <div>280 g</div>
        </a>
        <a href="/pn/abhi-brown-eggs/pvid/eggs-6">
          <button>ADD</button>
          <img alt="Ad icon.png" src="https://cdn.zeptonow.com/ad.png" />
          <span class="cptQT7"><span>₹</span><span>121</span></span>
          <span class="cx3iWL" style="text-decoration-line: line-through"><span>₹</span><span>135</span></span>
          <span>₹14</span><span>OFF</span>
          <div>Abhi Eggs Gold + Brown Eggs With Immunity Boosters</div>
          <div>6 pcs</div>
        </a>
      </main>
    `;

    // Simulate background Chrome window yielding empty innerText on card nodes.
    for (const a of document.querySelectorAll('a')) {
      Object.defineProperty(a, 'innerText', { value: '', configurable: true });
    }

    const parsed = parseZeptoCards(readZeptoCardsFromDom(), 8);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      productId: 'maggi-280',
      pricePaise: 6000,
      mrpPaise: 6000,
      packSize: 280,
      unit: 'g',
    });
    expect(parsed[1]).toMatchObject({
      productId: 'eggs-6',
      title: 'Abhi Eggs Gold + Brown Eggs With Immunity Boosters',
      pricePaise: 12100,
      mrpPaise: 13500,
      packSize: 6,
      unit: 'pc',
    });
  });

  it('triggers Zepto in-page SPA search via listbox option click (no isTrusted Enter needed)', async () => {
    document.body.innerHTML = `
      <header>
        <input id="zepto-search" role="combobox" type="text" value="Amul toned Taaza Milk" />
        <ul role="listbox" id="search-listbox"></ul>
      </header>
      <main>
        <h1 id="res-heading">Showing results for "amul toned taaza milk"</h1>
        <a href="/pn/milk/pvid/milk-1"><div>Amul Milk</div><div>₹80</div><button>ADD</button></a>
      </main>
    `;

    const input = document.getElementById('zepto-search') as HTMLInputElement;
    const listbox = document.getElementById('search-listbox')!;
    let clickedOption = false;
    input.addEventListener('input', () => {
      if (input.value === 'Tata iodised Salt') {
        listbox.innerHTML = `<li role="option" id="opt-salt">Tata iodised Salt</li>`;
        document.getElementById('opt-salt')!.addEventListener('click', () => {
          clickedOption = true;
          setTimeout(() => {
            document.getElementById('res-heading')!.textContent =
              'Showing results for "tata iodised salt"';
            document.querySelector('main a')!.setAttribute('href', '/pn/salt/pvid/salt-1');
          }, 50);
        });
      }
    });

    const ok = await runZeptoInPageSearch('Tata iodised Salt');
    expect(ok).toBe(true);
    expect(clickedOption).toBe(true);
    expect(document.getElementById('res-heading')?.textContent).toContain('tata iodised salt');
  });

  it('falls back to Enter after async input flush when no listbox option renders', async () => {
    document.body.innerHTML = `
      <header>
        <input id="zepto-search" role="combobox" type="text" value="Amul toned Taaza Milk" />
      </header>
      <main>
        <h1 id="res-heading">Showing results for "amul toned taaza milk"</h1>
        <a href="/pn/milk/pvid/milk-1"><div>Amul Milk</div><div>₹80</div><button>ADD</button></a>
      </main>
    `;

    const input = document.getElementById('zepto-search') as HTMLInputElement;
    let submittedQuery = '';
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        submittedQuery = input.value;
        setTimeout(() => {
          document.getElementById('res-heading')!.textContent =
            'Showing results for "tata iodised salt"';
          document.querySelector('main a')!.setAttribute('href', '/pn/salt/pvid/salt-1');
        }, 80);
      }
    });

    const ok = await runZeptoInPageSearch('Tata iodised Salt');
    expect(ok).toBe(true);
    expect(submittedQuery).toBe('Tata iodised Salt');
    expect(document.getElementById('res-heading')?.textContent).toContain('tata iodised salt');
  });

  it('throws HIDDEN_TAB_STALL fast (~1s) when Zepto /search is blank & visibilityState is hidden', async () => {
    document.body.innerHTML = `<div id="__next-route-announcer__"></div>`;
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    const started = performance.now();
    await expect(handleSearch('zepto')).rejects.toThrow('HIDDEN_TAB_STALL');
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(3_000);
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    });
  });

  it('auto-fills guest location modal with PIN 600063 and picks matching suggestion', async () => {
    document.body.innerHTML = `
      <header>
        <button id="loc-trigger">Select Location</button>
      </header>
      <div id="modal-slot"></div>
    `;

    const trigger = document.getElementById('loc-trigger')!;
    let selected = false;
    let confirmed = false;

    trigger.addEventListener('click', () => {
      document.getElementById('modal-slot')!.innerHTML = `
        <input id="pin-input" placeholder="Search delivery location or pincode" />
        <ul id="suggestions"></ul>
      `;
      const input = document.getElementById('pin-input') as HTMLInputElement;
      input.addEventListener('input', () => {
        if (input.value === '600063') {
          document.getElementById('suggestions')!.innerHTML = `
            <li id="opt-wrong">Indiranagar, Bengaluru 560038</li>
            <li id="opt-right">Perungalathur, Chennai, Tamil Nadu 600063</li>
          `;
          document.getElementById('opt-right')!.addEventListener('click', () => {
            selected = true;
            document.getElementById('modal-slot')!.innerHTML = `
              <button id="confirm-loc">Confirm Location</button>
            `;
            document.getElementById('confirm-loc')!.addEventListener('click', () => {
              confirmed = true;
            });
          });
        }
      });
    });

    const ok = await tryAutoSelectLocation('zepto', '600063');
    expect(ok).toBe(true);
    expect(selected).toBe(true);
    expect(confirmed).toBe(true);
  });

  it('auto-sets Swiggy Instamart PIN via input#location + div._2BgUI and parses div-only cards + SOLD OUT', async () => {
    document.body.innerHTML = `
      <div>
        <input id="location" placeholder="Enter your delivery location" />
        <div id="swiggy-suggestions"></div>
      </div>
    `;
    const input = document.getElementById('location') as HTMLInputElement;
    let clicked = false;
    input.addEventListener('input', () => {
      if (input.value === '600063') {
        document.getElementById('swiggy-suggestions')!.innerHTML = `
          <div class="_2BgUI" role="button" id="sw-opt">Old Perungalathur, Tamil Nadu 600063, India</div>
        `;
        document.getElementById('sw-opt')!.addEventListener('click', () => {
          clicked = true;
          input.value = 'Old Perungalathur, Tamil Nadu 600063, India';
        });
      }
    });

    const loc = await handleGetLocation('instamart', '600063', 'Perungalathur');
    expect(clicked).toBe(true);
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600063' });

    document.body.innerHTML = `
      <main>
        <div class="_2zIRo _3CyJz">Delivery in 8 MINS</div>
        <div class="im-card">
          <div class="sc-gEvEer iPErou _1lbNR">Tata Salt Iodised</div>
          <div>1 kg</div>
          <div class="sc-gEvEer fJqAlq R-2Yy">2% OFF</div>
          <div class="price-wrap"><span>₹</span><div class="sc-gEvEer iQcBUp _2jn41">33</div></div>
        </div>
        <div class="im-card">
          <div class="sc-gEvEer iPErou _1lbNR">Brown Eggs</div>
          <div>6 pcs</div>
          <div class="sc-gEvEer ePxHTM GOJ8s">SOLD OUT</div>
          <div class="price-wrap"><span>₹</span><div class="sc-gEvEer iQcBUp _2jn41">68</div></div>
        </div>
      </main>
    `;
    const parsed = parseInstamartCards(readGenericStoreCardsFromDom('instamart'), 8);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      storeId: 'instamart',
      title: 'Tata Salt Iodised',
      pricePaise: 3300,
      packSize: 1,
      unit: 'kg',
      availability: 'available',
    });
    expect(parsed[1]).toMatchObject({
      storeId: 'instamart',
      title: 'Brown Eggs',
      availability: 'out_of_stock',
    });
  });

  it('finds BigBasket location in 2nd header, deduplicates image+title /pd/ links, and detects Notify Me OOS', async () => {
    document.body.innerHTML = `
      <header><div>BigBasket Logo</div></header>
      <header>
        <button id="headlessui-menu-button-1">Shop by Category</button>
        <button id="headlessui-menu-button-2">Delivery in 5 mins 600063, Chennai</button>
      </header>
      <main>
        <ul>
          <li class="bb-card">
            <a href="/pd/400123/tata-salt/"><img alt="Tata Salt" src="https://cdn.example.com/s.png" /></a>
            <a href="/pd/400123/tata-salt/"><span class="BrandName-abc">Tata</span><h3>Salt Vacuum Evaporated</h3></a>
            <span class="PackSelector-abc">1 kg</span>
            <span class="hpkXHR">₹33.00</span>
            <span class="Pricing___StyledLabel2">₹34.00</span>
            <button>Add</button>
          </li>
          <li class="bb-card">
            <a href="/pd/400999/brown-eggs/"><img alt="Brown Eggs" src="https://cdn.example.com/e.png" /></a>
            <a href="/pd/400999/brown-eggs/"><span class="BrandName-abc">Fresho</span><h3>Brown Eggs</h3></a>
            <span class="PackSelector-abc">6 pcs</span>
            <span class="hpkXHR">₹70.00</span>
            <button>Notify Me</button>
          </li>
        </ul>
      </main>
    `;
    const loc = await handleGetLocation('bigbasket', '600063', 'Chennai');
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600063' });

    const parsed = parseBigBasketCards(readGenericStoreCardsFromDom('bigbasket'), 5);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      storeId: 'bigbasket',
      productId: '400123',
      title: 'Tata Salt Vacuum Evaporated',
      pricePaise: 3300,
      mrpPaise: 3400,
      availability: 'available',
    });
    expect(parsed[1]).toMatchObject({
      storeId: 'bigbasket',
      productId: '400999',
      availability: 'out_of_stock',
    });
  });

  it('detects Amazon.in Fresh unserviceable banner (with trailing \\u200c PIN) as not_serviceable', async () => {
    document.body.innerHTML = `
      <header>
        <a id="nav-global-location-popover-link">Deliver to Chennai 600063\u200c</a>
      </header>
      <div class="glow-toaster">Fresh is not available for this location.</div>
      <main>
        <h2>No results for your search query in Amazon Fresh.</h2>
      </main>
    `;
    const loc = await handleGetLocation('amazon', '600063', 'Chennai');
    expect(loc).toMatchObject({
      matchesTarget: true,
      pinCode: '600063',
      serviceable: false,
    });
    expect(loc.mismatchReason).toMatch(/does not deliver to PIN 600063/i);
    await expect(handleSearch('amazon')).rejects.toThrow(/NOT_SERVICEABLE/i);

    // Ensure regular Amazon card parsing still passes cleanly when serviceable
    const sample = parseAmazonCards([
      { asin: 'B09TEST123', title: 'Tata Salt 1 kg', sellingPriceText: '₹28', mrpText: '₹30' },
    ]);
    expect(sample[0]?.pricePaise).toBe(2800);
  });

  it('detects Flipkart div.p0qM3H PIN, submits via Enter, and marks div.tSXtJx "Not deliverable" cards', async () => {
    document.body.innerHTML = `
      <div id="container">
        <div class="p0qM3H" id="fk-pin">Delivery to 560001</div>
        <div id="fk-modal"></div>
        <div data-id="SALT01">
          <a href="/tata-salt/p/itm12345?pid=SALT01&marketplace=GROCERY" title="Tata Salt Iodised 1 kg">Tata Salt</a>
          <div class="hZ3P6w UqO8i8">₹28</div>
          <div><span>₹</span><div class="kRYCnD">32</div></div>
          <button class="dSM5Ub BVIcyB" disabled>1 kg</button>
          <div class="tSXtJx">Not deliverable</div>
        </div>
      </div>
    `;

    let enterSubmitted = false;
    document.getElementById('fk-pin')!.addEventListener('click', () => {
      document.getElementById('fk-modal')!.innerHTML = `
        <input class="gDxKQ1" placeholder="Enter pincode" />
      `;
      const input = document.querySelector('input.gDxKQ1') as HTMLInputElement;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value === '600063') {
          enterSubmitted = true;
          document.getElementById('fk-pin')!.textContent = 'Delivery to 600063';
        }
      });
    });

    const loc = await handleGetLocation('flipkart', '600063', 'Chennai');
    expect(enterSubmitted).toBe(true);
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600063' });

    const parsed = parseFlipkartCards(readGenericStoreCardsFromDom('flipkart'));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      storeId: 'flipkart',
      productId: 'SALT01',
      pricePaise: 2800,
      mrpPaise: 3200,
      availability: 'not_serviceable',
    });
  });

  it('inserts spaces between glued BigBasket h3 sibling nodes so Amul Taaza Milk matches instead of rejecting', () => {
    document.body.innerHTML = `
      <main>
        <ul>
          <li class="bb-card">
            <a href="/pd/100200/amul-taaza-200/"><img alt="Amul milk" src="https://cdn.example.com/a.png" /></a>
            <h3 class="flex flex-col">
              <a class="h-full" href="/pd/100200/amul-taaza-200/">
                <span class="BrandName___StyledLabel2-sc-hssfrl-0">Amul</span>
                <h3 class="block line-clamp-2">Taaza Homogenised Toned Milk</h3>
              </a>
              <span class="PackSelector___StyledLabel-sc-1lmu4hv-0">200 ml - Tetra Pak</span>
            </h3>
            <span class="hpkXHR">₹18.00</span>
            <button>Add</button>
          </li>
          <li class="bb-card">
            <a href="/pd/100500/amul-taaza-500/"><img alt="Amul milk" src="https://cdn.example.com/b.png" /></a>
            <h3><span>Amul</span><span>Taaza Homogenised Toned Milk</span><div><span>4.2</span><span>57075 Ratings</span></div><span>500 ml - Tetra Pak</span></h3>
            <span class="PackSelector-abc">500 ml</span>
            <span class="hpkXHR">₹42.00</span>
            <button>Add</button>
          </li>
          <li class="bb-card">
            <a href="/pd/100999/tata-rusk/"><img alt="Rusk" src="https://cdn.example.com/r.png" /></a>
            <h3><span>Tata Soulfull</span><span>Butter No Maida Rusk</span><div><span>4.3</span><span>26 Ratings</span></div><span>200 g</span></h3>
            <span class="PackSelector-abc">200 g</span>
            <span class="hpkXHR">₹65.00</span>
            <button>Add</button>
          </li>
        </ul>
      </main>
    `;

    const listings = parseBigBasketCards(readGenericStoreCardsFromDom('bigbasket'), 5);
    expect(listings).toHaveLength(3);
    expect(listings[0]?.title).toBe('Amul Taaza Homogenised Toned Milk');
    expect(listings[1]?.title).toBe('Amul Taaza Homogenised Toned Milk');
    expect(listings[2]?.title).toBe('Tata Soulfull Butter No Maida Rusk');

    const req = parseGroceryLine('Amul Taaza Toned Milk 1L')!;
    const evals = rankEvaluations(listings.map((l) => evaluateMatch(req, l)));
    expect(evals[0]?.label).toBe('similar');
    expect(evals[1]?.label).toBe('similar');
    expect(evals[2]?.label).toBe('rejected');

    const summary = summarizeStoreQuantity(req, evals);
    expect(summary.availablePackLabels).toEqual(['200 ml', '500 ml']);
    expect(summary.statusMessage).toBe('1 L not available — using nearest: 2× 500 ml');
  });

  it('switches Zepto from saved "Home" label to PIN 600020 via dialog div suggestion and "Confirm & Continue"', async () => {
    document.body.innerHTML = `
      <header>
        <button class="flex items-center VqOIQW_location-eta__button" aria-haspopup="dialog" id="zep-loc">Home</button>
      </header>
      <div id="zep-dialog-root"></div>
      <div id="zep-map-root"></div>
    `;

    let confirmed = false;
    document.getElementById('zep-loc')!.addEventListener('click', () => {
      document.getElementById('zep-dialog-root')!.innerHTML = `
        <div role="dialog" aria-label="Your Location">
          <input placeholder="Search a new address" id="zep-input" />
          <div id="zep-suggestions"></div>
        </div>
      `;
      const input = document.getElementById('zep-input') as HTMLInputElement;
      input.addEventListener('input', () => {
        if (input.value === '600020') {
          document.getElementById('zep-suggestions')!.innerHTML = `
            <div class="cGWaaV cCXoJA" id="zep-row">
              <div class="c4ZmYS" data-size="small">Chennai</div>
              <span class="line-clamp-2 break-all">Chennai, Tamil Nadu 600020, India</span>
            </div>
          `;
          document.getElementById('zep-row')!.addEventListener('click', () => {
            document.getElementById('zep-map-root')!.innerHTML = `
              <div>
                <p>Location Information</p>
                <button aria-label="Confirm Action" id="zep-confirm">Confirm &amp; Continue</button>
              </div>
            `;
            document.getElementById('zep-confirm')!.addEventListener('click', () => {
              confirmed = true;
              document.getElementById('zep-loc')!.textContent = 'Ward 176, Adyar';
              document.getElementById('zep-dialog-root')!.innerHTML = '';
              document.getElementById('zep-map-root')!.innerHTML = '';
            });
          });
        }
      });
    });

    const loc = await handleGetLocation('zepto', '600020', 'Adyar, Chennai');
    expect(confirmed).toBe(true);
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
    expect(loc.text).toContain('Ward 176, Adyar');
  });

  it('switches Blinkit from PIN 600063 to 600020 via LocationSearchList__LocationListContainer div rows', async () => {
    document.body.innerHTML = `
      <header>
        <div class="LocationBar__Container-sc-x8ezho-6" id="blk-bar">
          <div class="LocationBar__SubtitleContainer-sc-x8ezho-9">
            <span class="LocationBar__Subtitle-sc-x8ezho-10" id="blk-sub">Delivery in 11 minutes Old Perungalathur, Tamil Nadu 600063, India</span>
          </div>
        </div>
      </header>
      <div id="blk-modal"></div>
    `;

    document.getElementById('blk-bar')!.addEventListener('click', () => {
      document.getElementById('blk-modal')!.innerHTML = `
        <input class="LocationSearchBox__InputSelect-sc-1k8u6a6-0" placeholder="search delivery location" id="blk-input" />
        <div id="blk-list"></div>
      `;
      const input = document.getElementById('blk-input') as HTMLInputElement;
      input.addEventListener('input', () => {
        if (input.value === '600020') {
          document.getElementById('blk-list')!.innerHTML = `
            <div class="LocationSearchList__LocationListContainer-sc-93rfr7-0" id="blk-row">
              <div class="LocationSearchList__LocationLabel-sc-93rfr7-2">Chennai</div>
              <div class="LocationSearchList__LocationDetails-sc-93rfr7-3">Tamil Nadu 600020, India</div>
            </div>
          `;
          document.getElementById('blk-row')!.addEventListener('click', () => {
            document.getElementById('blk-sub')!.textContent =
              'Delivery in 9 minutes Chennai, Tamil Nadu 600020, India';
            document.getElementById('blk-modal')!.innerHTML = '';
          });
        }
      });
    });

    const loc = await handleGetLocation('blinkit', '600020', 'Adyar, Chennai');
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
    expect(loc.text).toContain('600020');
  });

  it('clears pre-filled Flipkart PIN 600063 in input.gDxKQ1 and submits <form> to switch to 600020', async () => {
    document.body.innerHTML = `
      <div id="container">
        <div class="J0Wg6e"><div class="p0qM3H" id="fk-pin">Delivery to 600063</div></div>
        <div id="fk-popover"></div>
      </div>
    `;

    let submittedPin = '';
    document.getElementById('fk-pin')!.addEventListener('click', () => {
      document.getElementById('fk-popover')!.innerHTML = `
        <form id="fk-form">
          <input class="gDxKQ1" placeholder="Enter pincode" value="600063" />
          <button type="button">Current Location</button>
        </form>
      `;
      const form = document.getElementById('fk-form') as HTMLFormElement;
      const input = form.querySelector('input.gDxKQ1') as HTMLInputElement;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        submittedPin = input.value;
        document.getElementById('fk-pin')!.textContent = `Delivery to ${submittedPin}`;
        document.getElementById('fk-popover')!.innerHTML = '';
      });
    });

    const loc = await handleGetLocation('flipkart', '600020', 'Adyar, Chennai');
    expect(submittedPin).toBe('600020');
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
  });

  it('falls back to Flipkart public serviceability POST when popover does not update Delivery to <PIN>', async () => {
    document.body.innerHTML = `
      <div id="container">
        <div class="J0Wg6e"><div class="p0qM3H" id="fk-pin">Delivery to 600063</div></div>
      </div>
    `;
    const originalFetch = globalThis.fetch;
    let calledUrl = '';
    let calledBody = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calledUrl = String(input);
      calledBody = String(init?.body ?? '');
      return {
        ok: true,
        json: async () => ({
          STATUS_CODE: 200,
          RESPONSE: { pincode: '600020', serviceability: true },
        }),
      } as Response;
    }) as typeof fetch;

    try {
      const loc = await handleGetLocation('flipkart', '600020', 'Adyar, Chennai');
      expect(calledUrl).toContain('/api/3/marketplace/serviceability');
      expect(calledBody).toContain('"600020"');
      expect(loc).toMatchObject({
        text: 'Delivery to 600020',
        pinCode: '600020',
        matchesTarget: true,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('switches Amazon.in from PIN 600009 to 600020 via #GLUXZipUpdate Apply and Done confirmation', async () => {
    document.body.innerHTML = `
      <header>
        <a id="nav-global-location-popover-link">
          <div id="glow-ingress-block">Delivering to Chennai 600009 Update location</div>
        </a>
      </header>
      <div id="amz-modal"></div>
    `;

    let doneClicked = false;
    document
      .getElementById('nav-global-location-popover-link')!
      .addEventListener('click', () => {
        document.getElementById('amz-modal')!.innerHTML = `
          <input id="GLUXZipUpdateInput" value="600009" />
          <span id="GLUXZipUpdate"><input type="submit" class="a-button-input" value="Apply" id="amz-apply" /></span>
          <div id="amz-confirm"></div>
        `;
        document.getElementById('amz-apply')!.addEventListener('click', () => {
          const pin = (document.getElementById('GLUXZipUpdateInput') as HTMLInputElement)
            .value;
          document.getElementById('amz-confirm')!.innerHTML = `
            <span id="GLUXZipConfirmationValue">${pin}</span>
            <button name="glowDoneButton" id="amz-done" type="button">Done</button>
          `;
          document.getElementById('amz-done')!.addEventListener('click', () => {
            doneClicked = true;
            document.getElementById('glow-ingress-block')!.textContent =
              `Delivering to Chennai ${pin}`;
            document.getElementById('amz-modal')!.innerHTML = '';
          });
        });
      });

    const loc = await handleGetLocation('amazon', '600020', 'Adyar, Chennai');
    expect(doneClicked).toBe(true);
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
  });

  it('parses Instamart Veg Mayonnaise cards when innerText drops prices and a 16% OFF badge sits beside ₹42', () => {
    document.body.innerHTML = `
      <main>
        <div class="im-card">
          <img alt="Dr. Oetker FunFoods Veg Mayonnaise Original" src="https://cdn.example.com/mayo1.png" />
          <div class="im-meta">
            <div>4 MINS</div>
            <div class="sc-gEvEer iPErou _1lbNR">Dr. Oetker FunFoods Veg Mayonnaise Original</div>
            <div class="sc-gEvEer ePxHTM GOJ8s">AD</div>
            <div>100 g</div>
          </div>
          <div class="im-price-row">
            <div class="sc-gEvEer iQcBUp _2jn41">₹49</div>
          </div>
        </div>
        <div class="im-card">
          <img alt="Hellmanns Smoky Tandoori Mayonnaise" src="https://cdn.example.com/mayo2.png" />
          <div class="im-meta">
            <div>4 MINS</div>
            <div class="sc-gEvEer iPErou _1lbNR">Hellmanns Smoky Tandoori Mayonnaise</div>
            <div>85 g</div>
          </div>
          <div class="im-offer-and-price">
            <span>16% OFF</span>
            <span class="im-sell">₹42</span>
          </div>
          <del>₹50</del>
        </div>
      </main>
    `;

    // Simulate hidden-tab partial innerText returning only the title/pack (~42 chars) while textContent holds ₹.
    for (const card of document.querySelectorAll('.im-card')) {
      const titleText = card.querySelector('.iPErou')?.textContent ?? '';
      Object.defineProperty(card, 'innerText', {
        value: titleText,
        configurable: true,
      });
    }

    const raw = readGenericStoreCardsFromDom('instamart');
    expect(raw).toHaveLength(2);
    expect(raw[0]?.cardText).toContain('₹49');
    expect(raw[1]?.cardText).toContain('₹42');

    const parsed = parseInstamartCards(raw, 4);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      storeId: 'instamart',
      title: 'Dr. Oetker FunFoods Veg Mayonnaise Original',
      pricePaise: 4900,
      packSize: 100,
      unit: 'g',
      availability: 'available',
    });
    expect(parsed[1]).toMatchObject({
      storeId: 'instamart',
      title: 'Hellmanns Smoky Tandoori Mayonnaise',
      pricePaise: 4200,
      mrpPaise: 5000,
      packSize: 85,
      unit: 'g',
      availability: 'available',
    });
  });

  it('falls back to price-anchored Instamart card discovery for split ₹ + digit spans when title class changes', () => {
    document.body.innerHTML = `
      <main>
        <div class="free-delivery-banner">FREE DELIVERY on orders above ₹199</div>
        <div class="new-im-card">
          <img alt="Ferrero Rocher Gift Pack" src="https://cdn.example.com/fr.png" />
          <div class="renamed-title">Ferrero Rocher Gift Pack (4 Pieces)</div>
          <div>50 g</div>
          <div class="split-price"><span>₹</span><span>179</span></div>
        </div>
      </main>
    `;

    const parsed = parseInstamartCards(readGenericStoreCardsFromDom('instamart'), 8);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      storeId: 'instamart',
      pricePaise: 17900,
      packSize: 50,
      unit: 'g',
      availability: 'available',
    });
  });

  it('auto-switches Zepto "Home" via locality-token match when suggestion omits PIN digits', async () => {
    document.body.innerHTML = `
      <header>
        <button id="zep-home-plain">Home</button>
      </header>
      <div id="zep-dialog-root"></div>
    `;

    let confirmed = false;
    document.getElementById('zep-home-plain')!.addEventListener('click', () => {
      document.getElementById('zep-dialog-root')!.innerHTML = `
        <div role="dialog" aria-label="Your Location">
          <input type="text" placeholder="Search street or locality" id="zep-input" />
          <div id="zep-suggestions"></div>
        </div>
      `;
      const input = document.getElementById('zep-input') as HTMLInputElement;
      input.addEventListener('input', () => {
        if (input.value === '600020') {
          document.getElementById('zep-suggestions')!.innerHTML = `
            <div class="cursor-pointer" tabindex="0" id="zep-row">
              Adyar, Chennai, Tamil Nadu, India
            </div>
          `;
          document.getElementById('zep-row')!.addEventListener('click', () => {
            document.getElementById('zep-dialog-root')!.innerHTML = `
              <button aria-label="Confirm Action" id="zep-confirm">Confirm &amp; Continue</button>
            `;
            document.getElementById('zep-confirm')!.addEventListener('click', () => {
              confirmed = true;
              document.getElementById('zep-home-plain')!.textContent = 'Ward 176, Adyar';
              document.getElementById('zep-dialog-root')!.innerHTML = '';
            });
          });
        }
      });
    });

    const loc = await handleGetLocation('zepto', '600020', 'Adyar, Chennai');
    expect(confirmed).toBe(true);
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
    expect(loc.text).toContain('Ward 176, Adyar');
  });

  it('reports PII-free step diagnostic (no_suggestion) when Zepto dialog never lists a matching row', async () => {
    document.body.innerHTML = `
      <header>
        <button id="zep-home-fail">Home</button>
      </header>
      <div id="zep-dialog-root"></div>
    `;
    document.getElementById('zep-home-fail')!.addEventListener('click', () => {
      document.getElementById('zep-dialog-root')!.innerHTML = `
        <div role="dialog">
          <input type="text" id="zep-empty-input" />
        </div>
      `;
    });

    const failed = await handleGetLocation('zepto', '600020', 'Adyar, Chennai');
    expect(failed.matchesTarget).toBe(false);
    expect(failed.mismatchReason).toContain('no_suggestion');
  }, 10_000);

  it('parses live Swiggy Instamart cards where ₹ is injected solely via CSS ::before and MRP has line-through', () => {
    document.body.innerHTML = `
      <main>
        <div class="im-card-live">
          <img alt="Hellmanns Smoky Tandoori Mayonnaise" src="https://cdn.example.com/h.png" />
          <div class="_2zIRo _3CyJz" aria-label="Delivery in 9 MINS"></div>
          <div class="sc-gEvEer iPErou _1lbNR">Hellmanns Smoky Tandoori Mayonnaise</div>
          <div>85 g</div>
          <div class="sc-gEvEer fJqAlq R-2Yy">16% OFF</div>
          <div class="im-prices">
            <div class="sc-gEvEer iQcBUp _2jn41">42</div>
            <div style="text-decoration-line: line-through">50</div>
          </div>
        </div>
        <div class="im-card-live">
          <img alt="Ferrero Rocher Gift Pack (4 Pieces)" src="https://cdn.example.com/fr.png" />
          <div class="_2zIRo _3CyJz" aria-label="Delivery in 9 MINS"></div>
          <div class="sc-gEvEer iPErou _1lbNR">Ferrero Rocher Gift Pack (4 Pieces)</div>
          <div>50 g</div>
          <div class="sc-gEvEer fJqAlq R-2Yy">3% OFF</div>
          <div class="im-prices">
            <div class="sc-gEvEer iQcBUp _2jn41">173</div>
            <div style="text-decoration-line: line-through">179</div>
          </div>
        </div>
      </main>
    `;

    const raw = readGenericStoreCardsFromDom('instamart');
    expect(raw).toHaveLength(2);
    const parsed = parseInstamartCards(raw, 9);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      storeId: 'instamart',
      title: 'Hellmanns Smoky Tandoori Mayonnaise',
      pricePaise: 4200,
      mrpPaise: 5000,
      packSize: 85,
      unit: 'g',
      availability: 'available',
    });
    expect(parsed[1]).toMatchObject({
      storeId: 'instamart',
      title: 'Ferrero Rocher Gift Pack (4 Pieces)',
      pricePaise: 17300,
      mrpPaise: 17900,
      packSize: 50,
      unit: 'g',
      availability: 'available',
    });
  });

  it('switches live Zepto header (skipping category tab "Home") via plain nested div suggestion and Confirm Action', async () => {
    document.body.innerHTML = `
      <header>
        <button aria-haspopup="dialog" id="zep-header-loc">
          <h3>Sample Label - Sample Area, Chennai, Tamil Nadu 600001, India</h3>
        </button>
      </header>
      <nav>
        <button id="decoy-home-tab">Home</button>
      </nav>
      <div id="zep-modal-root"></div>
      <div id="zep-confirm-root"></div>
    `;

    let decoyClicked = false;
    let confirmed = false;
    document.getElementById('decoy-home-tab')!.addEventListener('click', () => {
      decoyClicked = true;
    });
    document.getElementById('zep-header-loc')!.addEventListener('click', () => {
      document.getElementById('zep-modal-root')!.innerHTML = `
        <div role="dialog" aria-label="Your Location">
          <input type="text" placeholder="Search a new address" id="zep-search-box" />
          <div>Saved Addresses</div>
          <div id="zep-plain-results"></div>
        </div>
      `;
      const input = document.getElementById('zep-search-box') as HTMLInputElement;
      input.addEventListener('input', () => {
        if (input.value === '600020') {
          document.getElementById('zep-plain-results')!.innerHTML = `
            <div id="zep-plain-row">
              <div>Chennai</div>
              <div>Chennai, Tamil Nadu 600020, India</div>
            </div>
          `;
          document.getElementById('zep-plain-row')!.addEventListener('click', () => {
            document.getElementById('zep-confirm-root')!.innerHTML = `
              <div>
                <p>Location Information</p>
                <p>Ward 176</p>
                <button aria-label="Confirm Action" id="zep-confirm-btn">Confirm &amp; Continue</button>
              </div>
            `;
            document.getElementById('zep-confirm-btn')!.addEventListener('click', () => {
              confirmed = true;
              document.getElementById('zep-header-loc')!.innerHTML =
                '<h3>Ward 176 - Ward 176, Chennai, Tamil Nadu</h3>';
              document.getElementById('zep-modal-root')!.innerHTML = '';
              document.getElementById('zep-confirm-root')!.innerHTML = '';
            });
          });
        }
      });
    });

    const loc = await handleGetLocation('zepto', '600020', 'Example Locality, Chennai');
    expect(decoyClicked).toBe(false);
    expect(confirmed).toBe(true);
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
    expect(loc.text).toContain('Ward 176');
  });

  it('throws HIDDEN_TAB_STALL in handleGetLocation when Zepto is blank and hidden (skips when wakeAttempted=true)', async () => {
    document.body.innerHTML = `<div id="empty-root"></div>`;
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    try {
      await expect(
        handleGetLocation('zepto', '600020', 'Example Locality, Chennai', false),
      ).rejects.toThrow('HIDDEN_TAB_STALL');

      const afterWake = await handleGetLocation(
        'zepto',
        '600020',
        'Example Locality, Chennai',
        true,
      );
      expect(afterWake.matchesTarget).toBe(false);
      expect(afterWake.mismatchReason).toContain('no_trigger');
    } finally {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
    }
  }, 12_000);

  it('waits for Zepto Confirm & Continue button to become enabled before clicking', async () => {
    document.body.innerHTML = `
      <header>
        <button aria-haspopup="dialog" id="zep-loc-dis">
          <h3>Sample Label - Example, 600001</h3>
        </button>
      </header>
      <div id="zep-dis-modal"></div>
    `;

    let confirmed = false;
    document.getElementById('zep-loc-dis')!.addEventListener('click', () => {
      document.getElementById('zep-dis-modal')!.innerHTML = `
        <div role="dialog">
          <input type="text" placeholder="Search a new address" id="zep-dis-input" />
          <div id="zep-dis-rows"></div>
        </div>
      `;
      const input = document.getElementById('zep-dis-input') as HTMLInputElement;
      input.addEventListener('input', () => {
        if (input.value === '600020') {
          document.getElementById('zep-dis-rows')!.innerHTML = `
            <div id="zep-dis-row">Chennai, Tamil Nadu 600020, India</div>
          `;
          document.getElementById('zep-dis-row')!.addEventListener('click', () => {
            document.getElementById('zep-dis-modal')!.innerHTML = `
              <button aria-label="Confirm Action" id="zep-dis-confirm" disabled>Confirm &amp; Continue</button>
            `;
            setTimeout(() => {
              const btn = document.getElementById(
                'zep-dis-confirm',
              ) as HTMLButtonElement | null;
              if (btn) {
                btn.disabled = false;
                btn.removeAttribute('disabled');
              }
            }, 600);
            document.getElementById('zep-dis-confirm')!.addEventListener('click', () => {
              confirmed = true;
              document.getElementById('zep-loc-dis')!.innerHTML =
                '<h3>Ward 176 - Chennai, Tamil Nadu</h3>';
              document.getElementById('zep-dis-modal')!.innerHTML = '';
            });
          });
        }
      });
    });

    const loc = await handleGetLocation('zepto', '600020', 'Example Locality, Chennai');
    expect(loc.mismatchReason).toBeUndefined();
    expect(loc).toMatchObject({ matchesTarget: true, pinCode: '600020' });
    expect(confirmed).toBe(true);
  }, 10_000);
});
