import { BookmarkPlus, MapPin, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { SAMPLE_GROCERY_LISTS } from '@/adapters/fake/fixtures';
import {
  createEmptyItem,
  parseGroceryList,
  type Address,
  type AppSettings,
  type RequestedItem,
  type SavedList,
  type SimulationScenario,
  type Unit,
} from '@/core';
import { formatCount } from '../utils/format';

interface ListViewProps {
  addresses: Address[];
  selectedAddressId: string | null;
  onSelectAddress: (id: string) => void;
  onAddAddress: () => void;
  settings: AppSettings;
  onChangeScenario: (scenario: SimulationScenario) => void;
  rawText: string;
  onChangeRawText: (text: string) => void;
  items: RequestedItem[];
  onChangeItems: (items: RequestedItem[]) => void;
  savedLists: SavedList[];
  onSaveList: (name: string) => void;
  onLoadList: (list: SavedList) => void;
  onCompare: () => void;
  isComparing: boolean;
  isWorkspace?: boolean;
}

const UNITS: readonly Unit[] = ['g', 'kg', 'ml', 'l', 'pc', 'pack', 'dozen'];

const SCENARIO_PILLS: readonly (readonly [SimulationScenario, string])[] = [
  ['default', 'Grocery basket'],
  ['case_a', 'Case A'],
  ['case_b', 'Case B'],
  ['edge_cases', 'Edge cases'],
  ['worst_case', 'Worst case'],
];

export function ListView({
  addresses,
  selectedAddressId,
  onSelectAddress,
  onAddAddress,
  settings,
  onChangeScenario,
  rawText,
  onChangeRawText,
  items,
  onChangeItems,
  savedLists,
  onSaveList,
  onLoadList,
  onCompare,
  isComparing,
  isWorkspace = false,
}: ListViewProps) {
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [saveListName, setSaveListName] = useState('');
  const [showSaveRow, setShowSaveRow] = useState(false);

  const selectedAddress = addresses.find((a) => a.id === selectedAddressId) ?? null;

  const handleParse = (): void => {
    const { items: parsed, truncatedCount } = parseGroceryList(rawText, 20);
    onChangeItems(parsed);
    if (truncatedCount > 0) {
      setParseNotice(
        `Parsed first 20 items (${formatCount(truncatedCount, 'extra item')} skipped — v1 limit is 20).`,
      );
    } else if (parsed.length === 0) {
      setParseNotice('Enter at least one grocery item to parse.');
    } else {
      setParseNotice(
        `Understood ${formatCount(parsed.length, 'item')}. Review or edit below.`,
      );
    }
  };

  const handleScenarioSample = (scenario: SimulationScenario): void => {
    onChangeScenario(scenario);
    const text = SAMPLE_GROCERY_LISTS[scenario];
    onChangeRawText(text);
    const { items: parsed } = parseGroceryList(text, 20);
    onChangeItems(parsed);
    setParseNotice(
      `Loaded ${formatCount(parsed.length, 'item')} for "${scenario.replace('_', ' ')}".`,
    );
  };

  const updateItem = (id: string, patch: Partial<RequestedItem>): void => {
    onChangeItems(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeItem = (id: string): void => {
    onChangeItems(items.filter((item) => item.id !== id));
  };

  const addBlankRow = (): void => {
    if (items.length >= 20) return;
    onChangeItems([...items, createEmptyItem(`item-${Date.now()}`)]);
  };

  const validItemsCount = items.filter((i) => i.name.trim().length > 0).length;
  const enabledStoreCount = Object.values(settings.stores).filter((s) => s.enabled).length;
  const canCompare =
    Boolean(selectedAddress) && validItemsCount > 0 && enabledStoreCount > 0 && !isComparing;

  return (
    <div className="ps-view-enter flex flex-col gap-3">
      {/* Delivery address */}
      <section className="ps-surface rounded-2xl p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <label
            htmlFor="delivery-address-select"
            className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-slate-900"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <span className="truncate">Delivery address</span>
          </label>
          <button
            type="button"
            onClick={onAddAddress}
            className="ps-press shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-emerald-700 hover:bg-emerald-50 hover:text-emerald-900"
          >
            + Add / Pin
          </button>
        </div>

        {addresses.length === 0 ? (
          <button
            type="button"
            onClick={onAddAddress}
            className="ps-press flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-3 py-2.5 text-xs font-medium text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            Add PIN code, use location, or drop a map pin
          </button>
        ) : (
          <div className="flex flex-col gap-1.5">
            <select
              id="delivery-address-select"
              value={selectedAddressId ?? ''}
              onChange={(e) => onSelectAddress(e.target.value)}
              className="ps-tabular w-full rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-2 text-xs font-medium text-slate-900"
            >
              {addresses.map((addr) => (
                <option key={addr.id} value={addr.id}>
                  {addr.label} — {addr.pinCode}
                </option>
              ))}
            </select>
            {selectedAddress && (
              <p className="truncate text-[11px] text-slate-500" title={selectedAddress.text}>
                {selectedAddress.text}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Simulation scenario switcher */}
      {settings.simulationMode && (
        <section className="rounded-2xl border border-sky-200/80 bg-sky-50/75 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="ps-micro-label text-[10px] font-bold uppercase text-sky-900">
              Simulation Mode
            </span>
            <span className="shrink-0 text-[10px] font-medium whitespace-nowrap text-sky-800">
              No live stores hit
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIO_PILLS.map(([scenario, label]) => {
              const active = settings.simulationScenario === scenario;
              return (
                <button
                  key={scenario}
                  type="button"
                  onClick={() => handleScenarioSample(scenario)}
                  className={`ps-press rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                    active
                      ? 'border-sky-800 bg-sky-800 text-white shadow-xs'
                      : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100/70'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Grocery list input */}
      <section className="ps-surface rounded-2xl p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <label
            htmlFor="grocery-list-input"
            className="text-[12px] font-semibold text-slate-900"
          >
            Grocery list
          </label>
          {savedLists.length > 0 && (
            <select
              aria-label="Load saved list"
              defaultValue=""
              onChange={(e) => {
                const chosen = savedLists.find((l) => l.id === e.target.value);
                if (chosen) onLoadList(chosen);
                e.target.value = '';
              }}
              className="max-w-[148px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
            >
              <option value="" disabled>
                Load saved list…
              </option>
              {savedLists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <textarea
          id="grocery-list-input"
          rows={6}
          value={rawText}
          onChange={(e) => onChangeRawText(e.target.value)}
          placeholder={
            'Amul Taaza Toned Milk 1L\nAashirvaad Atta 5 kg\nMaggi Noodles 280g x 3'
          }
          className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400"
        />

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleParse}
            className="ps-press rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-slate-50"
          >
            Parse list
          </button>
          <button
            type="button"
            onClick={() => setShowSaveRow((prev) => !prev)}
            disabled={validItemsCount === 0}
            className="ps-press inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Save list
          </button>
        </div>

        {showSaveRow && (
          <div className="mt-2 flex gap-1.5">
            <input
              type="text"
              value={saveListName}
              onChange={(e) => setSaveListName(e.target.value)}
              placeholder="Weekly essentials"
              aria-label="List name"
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const name = saveListName.trim();
                if (!name) return;
                onSaveList(name);
                setSaveListName('');
                setShowSaveRow(false);
              }}
              className="ps-press shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Save
            </button>
          </div>
        )}

        {parseNotice && (
          <p className="mt-2 text-[11px] leading-snug text-slate-600">{parseNotice}</p>
        )}

        {isWorkspace && (
          <button
            type="button"
            onClick={onCompare}
            disabled={!canCompare}
            className="ps-press mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm shadow-emerald-900/15 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
          >
            <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
            <span className="truncate">
              {isComparing
                ? 'Comparing stores…'
                : `Compare across ${formatCount(enabledStoreCount, 'store')}`}
            </span>
          </button>
        )}
      </section>

      {/* Editable parsed rows */}
      <section className="ps-surface rounded-2xl p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="ps-tabular text-[12px] font-semibold text-slate-900">
            Items <span className="font-normal text-slate-500">({items.length}/20)</span>
          </h2>
          <button
            type="button"
            onClick={addBlankRow}
            disabled={items.length >= 20}
            className="ps-press inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Add row
          </button>
        </div>

        {items.length === 0 ? (
          <p className="rounded-xl bg-slate-50 py-4 text-center text-xs text-slate-500">
            Paste items above and click Parse list, or add a row manually.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-slate-200/80 bg-[#F8F9FB] p-2.5"
              >
                <div className="flex items-start gap-1.5">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updateItem(item.id, { name: e.target.value })}
                    placeholder="Item name"
                    aria-label="Item name"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                  />
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={item.quantity}
                    onChange={(e) =>
                      updateItem(item.id, {
                        quantity: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                      })
                    }
                    aria-label={`Quantity for ${item.name || 'item'}`}
                    className="ps-tabular w-12 shrink-0 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-center text-xs font-medium"
                    title="Quantity"
                  />
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label={`Remove ${item.name || 'item'}`}
                    className="ps-press shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  <input
                    type="text"
                    value={item.brand ?? ''}
                    onChange={(e) =>
                      updateItem(item.id, { brand: e.target.value || undefined })
                    }
                    placeholder="Brand"
                    aria-label="Brand"
                    className="min-w-0 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={item.variant ?? ''}
                    onChange={(e) =>
                      updateItem(item.id, { variant: e.target.value || undefined })
                    }
                    placeholder="Variant"
                    aria-label="Variant"
                    className="min-w-0 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px]"
                  />
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={item.packSize ?? ''}
                    onChange={(e) =>
                      updateItem(item.id, {
                        packSize: e.target.value
                          ? Number.parseFloat(e.target.value)
                          : undefined,
                      })
                    }
                    placeholder="Size"
                    aria-label="Pack size"
                    className="ps-tabular min-w-0 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px]"
                  />
                  <select
                    value={item.unit ?? ''}
                    onChange={(e) =>
                      updateItem(item.id, {
                        unit: (e.target.value || undefined) as Unit | undefined,
                      })
                    }
                    aria-label="Unit"
                    className="min-w-0 rounded-lg border border-slate-200/80 bg-white px-1.5 py-1 text-[11px]"
                  >
                    <option value="">Unit</option>
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-600">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={item.allowOtherBrands}
                      onChange={(e) =>
                        updateItem(item.id, { allowOtherBrands: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded accent-emerald-700"
                    />
                    Other brands OK
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={item.allowOtherPackSizes}
                      onChange={(e) =>
                        updateItem(item.id, { allowOtherPackSizes: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded accent-emerald-700"
                    />
                    Other sizes OK
                  </label>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Primary Compare CTA (sticky only in compact side panel) */}
      {!isWorkspace && (
        <button
          type="button"
          onClick={onCompare}
          disabled={!canCompare}
          className="ps-press sticky bottom-3 z-10 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-4 py-3 text-[13px] font-semibold text-white shadow-lg shadow-emerald-900/15 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
        >
          <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
          <span className="truncate">
            {isComparing
              ? 'Comparing stores…'
              : `Compare across ${formatCount(enabledStoreCount, 'store')}`}
          </span>
        </button>
      )}
    </div>
  );
}
