import { describe, expect, it } from 'vitest';
import { PUNCH_CARD_MENU_ID, PUNCH_CARD_PRODUCT_ID, cloneInitialState, fixed, line } from './data';
import { EXTRA_SHOT, SOY_MILK, changeChoices, latteAdditions, currentRecipe, estimateUsage, inventoryBalances, weeklyReport, withChanges } from './estimates';
import { migrate } from './storage';
import { ANSWERS_UPDATE, MONTHLY_UPDATE, PEPPERMINT_UPDATE, PUNCH_CARD_UPDATE, SLEEVE_STICKER_UPDATE, SPECIAL_BUTTON_UPDATE, TREAT_UPDATE, VANILLA_UPDATE, WORKSHEET_UPDATE, applyAnswersUpdate, applyPeppermintUpdate, applyPunchCardUpdate, applySleeveStickerUpdate, applyWorksheetUpdate } from './updates';
import { makeSale, punchCardTotals, salesSlots } from './sales';
import { orderingMenu } from './orders';

const fresh = () => migrate(cloneInitialState('2026-10-01T00:00:00.000Z'));
const product = (state, id) => state.products.find((entry) => entry.id === id);
const recipeFor = (state, id) => currentRecipe(state.recipes, product(state, id).recipeKey);
const used = (estimate) => Object.fromEntries(estimate.usage.map((use) => [use.itemName, `${use.quantity} ${use.unit}`]));

describe('worksheet and owner-answer updates', () => {
  it('keeps the card and worksheet versions as history', () => {
    const versions = fresh().recipes.filter((recipe) => recipe.recipeKey === 'panther-paw-hot');
    expect(versions.map((recipe) => [recipe.versionLabel, !!recipe.supersededAt])).toEqual([['Recipe cards v1', true], ['Setup worksheet (Oct 2026)', true], ['Owner answers (Oct 2026)', true], ['Sleeve sticker added (Nov 2026)', false]]);
  });

  it('gives every signature drink a complete estimate', () => {
    const state = fresh();
    const estimate = estimateUsage(recipeFor(state, 'panther-paw-iced'), state.inventory, null);
    expect(estimate.status).toBe('complete');
    expect(used(estimate)).toEqual({ 'Cold cups': '1 each', 'Coffee Reg': '0.98 oz', 'Classic Caramel Syrup': '0.75 oz', 'Vanilla Syrup': '0.25 oz', 'Whole Milk': '6.9 oz', Ice: '2 oz', Whip: '0.352 oz', 'Caramel Drizzle': '1.38 oz' });
    const black = estimateUsage(recipeFor(state, 'black-panther-hot'), state.inventory, null);
    expect(black.status).toBe('complete');
    expect(used(black)['Chocolate syrup']).toBe('1 oz');
  });

  it('uses only the chosen flavor syrup and drizzle on a flavored latte', () => {
    const state = fresh();
    const recipe = recipeFor(state, 'latte-flavored-hot');
    const caramel = used(estimateUsage(recipe, state.inventory, 'Caramel'));
    expect(caramel['Classic Caramel Syrup']).toBe('0.75 oz');
    expect(caramel['Caramel Drizzle']).toBe('1.38 oz');
    expect(caramel['Vanilla Syrup']).toBeUndefined();
    const vanilla = estimateUsage(recipe, state.inventory, 'Vanilla + chocolate drizzle');
    expect(vanilla.status).toBe('complete');
    expect(used(vanilla)).toMatchObject({ 'Vanilla Syrup': '0.75 oz', 'Dark Ch Drizzle': '1.38 oz' });
    expect(used(vanilla)['Caramel Drizzle']).toBeUndefined();
  });

  it('adds whip to a plain latte only when chosen', () => {
    const state = fresh();
    const recipe = recipeFor(state, 'latte-plain-iced');
    expect(used(estimateUsage(recipe, state.inventory, 'No topping')).Whip).toBeUndefined();
    expect(used(estimateUsage(recipe, state.inventory, 'Whipped topping')).Whip).toBe('0.352 oz');
  });

  it('has recipes for iced espresso and both black coffees; only tea bags are still missing', () => {
    const state = fresh();
    for (const id of ['espresso-iced', 'black-coffee-hot', 'black-coffee-iced']) expect(estimateUsage(recipeFor(state, id), state.inventory, null).status).toBe('complete');
    expect(estimateUsage(recipeFor(state, 'hot-tea'), state.inventory, null).gaps).toEqual(['Tea bag: inventory item not confirmed']);
  });

  it('deducts converted amounts from inventory', () => {
    const state = fresh();
    const sale = { id: 's', productId: 'latte-plain-hot', soldAt: '2026-10-28T10:00:00.000Z', usage: estimateUsage(recipeFor(state, 'latte-plain-hot'), state.inventory, 'No topping').usage };
    const balances = inventoryBalances({ ...state, sales: [sale] });
    expect(balances['whole-milk'].estimate).toBeCloseTo(3 - 6.9 / 128, 3);
    expect(balances['hot-cups'].estimate).toBeCloseTo(0.5 - 1 / 25, 3);
    expect(balances['coffee-reg'].estimate).toBeCloseTo(0 - 0.49 / 18, 3);
  });

  it('fills units and counts sweet treat sleeves one by one', () => {
    const state = fresh();
    expect(product(state, 'black-coffee-iced')).toMatchObject({ temperature: 'iced', active: true, recipeKey: 'black-coffee-iced' });
    expect(state.inventory.find((item) => item.id === 'ice')).toMatchObject({ countUnit: 'bag', usageUnit: 'oz', usagePerCount: 320 });
    expect(state.inventory.find((item) => item.id === 'sweet-treat-sleeves')).toMatchObject({ countUnit: 'sleeve', usagePerCount: 1 });
  });

  it('never overwrites what staff already changed, and runs once', () => {
    const edited = cloneInitialState();
    edited.inventory = edited.inventory.map((item) => item.id === 'whole-milk' ? { ...item, countUnit: 'half gallon', usageUnit: 'oz', usagePerCount: 64 } : item);
    edited.recipes = edited.recipes.map((recipe) => recipe.recipeKey === 'rock-chalk-hot' ? { ...recipe, versionId: 'rock-chalk-hot-v2-custom', versionLabel: 'v2' } : recipe);
    const updated = applyAnswersUpdate(applyWorksheetUpdate(edited));
    expect(updated.inventory.find((item) => item.id === 'whole-milk').usagePerCount).toBe(64);
    expect(updated.recipes.filter((recipe) => recipe.recipeKey === 'rock-chalk-hot')).toHaveLength(1);
    expect(applyAnswersUpdate(applyWorksheetUpdate(updated))).toBe(updated);
    expect(updated.settings.appliedUpdates).toEqual([WORKSHEET_UPDATE, ANSWERS_UPDATE]);
  });
});

describe('monthly special', () => {
  it('has its own hot and iced button: Peppermint Mocha from the Dec 2026 card', () => {
    const state = fresh();
    expect(state.settings.monthlySpecial).toBe('Peppermint Mocha');
    expect(state.menuItems.find((entry) => entry.id === 'monthly-special')).toMatchObject({ active: true, kind: 'drink' });
    expect(product(state, 'latte-flavored-iced').options).not.toContain('Monthly Special');
    for (const temperature of ['hot', 'iced']) {
      const estimate = estimateUsage(recipeFor(state, `monthly-special-${temperature}`), state.inventory, null);
      // Crushed candy has no amount or inventory item yet; everything else is counted.
      expect(estimate.status).toBe('partial');
      expect(estimate.gaps).toEqual(['Crushed candy: quantity not specified']);
      expect(used(estimate)).toMatchObject({ 'Monthly Special Syrup': '0.5 oz', 'Chocolate syrup': '0.75 oz', 'Dark Ch Drizzle': '1.38 oz', 'Whole Milk': '6.9 oz', 'Coffee Reg': '0.49 oz', Whip: '0.352 oz' });
      expect(used(estimate)['Vanilla Syrup']).toBeUndefined();
      expect(used(estimate)['Caramel Drizzle']).toBeUndefined();
    }
    const choices = changeChoices(recipeFor(state, 'monthly-special-hot'), null, state.inventory, { additions: latteAdditions(recipeFor(state, 'latte-flavored-hot')) });
    expect(choices.remove).toEqual(['No whipped topping', 'No chocolate drizzle', 'No crushed candy']);
    expect(choices.add).not.toContain('Add chocolate');
    expect(used(estimateUsage(recipeFor(state, 'monthly-special-iced'), state.inventory, null)).Ice).toBe('4 oz');
    expect(inventoryBalances(state)['monthly-special-syrup'].estimate).toBe(0);
  });

  it('moves the special out of the latte on devices that had it as a latte choice', () => {
    const state = fresh();
    const latte = currentRecipe(state.recipes, 'latte-flavored-hot');
    const special = { ...latte, versionId: 'latte-flavored-hot-special-v4', version: latte.version + 1, versionLabel: 'Monthly special (Nov 2026)',
      lines: [...latte.lines, { id: 'flavor-special', role: 'syrup', label: 'Monthly Special Syrup', forOptions: ['Monthly Special'] }] };
    const before = {
      ...state,
      menuItems: state.menuItems.filter((entry) => entry.id !== 'monthly-special'),
      products: state.products.filter((entry) => entry.menuItemId !== 'monthly-special').map((entry) => entry.id === 'latte-flavored-hot' ? { ...entry, options: [...entry.options, 'Monthly Special'] } : entry),
      recipes: [...state.recipes.filter((recipe) => !recipe.recipeKey.startsWith('monthly-special')).map((recipe) => recipe.versionId === latte.versionId ? { ...recipe, supersededAt: '2026-11-02T00:00:00.000Z' } : recipe), special],
      settings: { ...state.settings, appliedUpdates: state.settings.appliedUpdates.filter((name) => name !== SPECIAL_BUTTON_UPDATE) },
    };
    const after = migrate(before);
    expect(product(after, 'latte-flavored-hot').options).not.toContain('Monthly Special');
    expect(currentRecipe(after.recipes, 'latte-flavored-hot').lines.some((entry) => entry.id === 'flavor-special')).toBe(false);
    expect(after.recipes.find((recipe) => recipe.versionId === special.versionId).supersededAt).toBeTruthy();
    expect(product(after, 'monthly-special-hot')).toMatchObject({ recipeKey: 'monthly-special-hot', price: 3.5 });
  });

  it('keeps the staff-chosen flavor name and runs once', () => {
    const state = fresh();
    const renamed = { ...state, settings: { ...state.settings, monthlySpecial: 'Peppermint' } };
    expect(migrate(renamed)).toEqual(renamed);
    expect(renamed.settings.appliedUpdates.slice(-7)).toEqual([MONTHLY_UPDATE, SPECIAL_BUTTON_UPDATE, VANILLA_UPDATE, TREAT_UPDATE, SLEEVE_STICKER_UPDATE, PUNCH_CARD_UPDATE, PEPPERMINT_UPDATE]);
  });
});

describe('plain vanilla latte', () => {
  it('is a flavor choice that uses vanilla syrup and no drizzle', () => {
    const state = fresh();
    expect(product(state, 'latte-flavored-iced').options.slice(0, 3)).toEqual(['Chocolate', 'Vanilla', 'Vanilla + chocolate drizzle']);
    const vanilla = used(estimateUsage(recipeFor(state, 'latte-flavored-hot'), state.inventory, 'Vanilla'));
    expect(vanilla['Vanilla Syrup']).toBe('0.75 oz');
    expect(vanilla['Dark Ch Drizzle']).toBeUndefined();
    expect(vanilla['Caramel Drizzle']).toBeUndefined();
    expect(vanilla.Whip).toBe('0.352 oz');
  });

  it('leaves a recipe staff saved themselves alone', () => {
    const state = fresh();
    const before = { ...state, settings: { ...state.settings, appliedUpdates: state.settings.appliedUpdates.filter((id) => id !== VANILLA_UPDATE) },
      recipes: state.recipes.map((recipe) => recipe.recipeKey === 'latte-flavored-hot' && !recipe.supersededAt ? { ...recipe, savedBy: 'Jen', lines: recipe.lines.map((entry) => entry.itemId === 'vanilla-syrup' ? { ...entry, forOptions: entry.forOptions.filter((option) => option !== 'Vanilla') } : entry) } : recipe) };
    const after = migrate(before);
    expect(recipeFor(after, 'latte-flavored-hot').savedBy).toBe('Jen');
    expect(after.settings.appliedUpdates).toContain(VANILLA_UPDATE);
  });
});

describe('bakery treat recipe', () => {
  it('uses one sleeve and one small sticker per treat', () => {
    const state = fresh();
    const product = state.products.find((entry) => entry.id === 'bakery-sweet-treat');
    expect(product.recipeKey).toBe('bakery-sweet-treat');
    const estimate = estimateUsage(recipeFor(state, 'bakery-sweet-treat'), state.inventory, null);
    expect(estimate.status).toBe('complete');
    expect(estimate.usage.map((use) => [use.itemId, use.quantity])).toEqual([['sweet-treat-sleeves', 1], ['stickers-small', 1]]);
    const sticker = (id) => state.inventory.find((item) => item.id === id);
    expect(sticker('stickers-large')).toMatchObject({ countUnit: 'sheet', usageUnit: 'each', usagePerCount: 6 });
    expect(sticker('stickers-small')).toMatchObject({ countUnit: 'sheet', usagePerCount: null });
  });
});

describe('sleeve stickers', () => {
  it('adds one large sticker to every hot drink with a sleeve, and none to iced drinks', () => {
    const state = fresh();
    const stickers = (id) => estimateUsage(recipeFor(state, id), state.inventory, null).usage.filter((use) => use.itemId === 'stickers-large').length;
    for (const id of ['panther-paw-hot', 'latte-plain-hot', 'latte-flavored-hot', 'black-coffee-hot', 'hot-tea']) expect(stickers(id)).toBe(1);
    for (const id of ['panther-paw-iced', 'latte-plain-iced', 'espresso-hot']) expect(stickers(id)).toBe(0);
  });

  it('leaves recipes staff saved alone', () => {
    const sleeve = { ...line('sleeve', 'consumable', 'Hot cup sleeve', fixed(1), 'each', 'hot-sleeves'), itemConfirmed: true };
    const recipe = { recipeKey: 'x', versionId: 'x1', version: 1, supersededAt: null, savedBy: 'Staff', lines: [sleeve] };
    const after = applySleeveStickerUpdate({ recipes: [recipe], settings: { appliedUpdates: [] } });
    expect(after.recipes).toEqual([recipe]);
  });
});

describe('drink changes', () => {
  it('offers toppings to take off, latte additions, an extra shot and soy milk', () => {
    const state = fresh();
    const additions = latteAdditions(recipeFor(state, 'latte-flavored-hot'));
    expect(additions.map((entry) => entry.name)).toEqual(['Add chocolate', 'Add vanilla', 'Add cookie', 'Add caramel', 'Add cinnamon sugar', 'Add sugar-free chocolate', 'Add sugar-free vanilla', 'Add whipped topping', 'Add chocolate drizzle', 'Add caramel drizzle']);
    const paw = changeChoices(recipeFor(state, 'panther-paw-hot'), null, state.inventory, { additions });
    expect(paw.remove).toEqual(['No whipped cream', 'No caramel drizzle']);
    expect(paw.add).toEqual(['Add chocolate', 'Add cookie', 'Add cinnamon sugar', 'Add sugar-free chocolate', 'Add sugar-free vanilla', 'Add chocolate drizzle', EXTRA_SHOT, SOY_MILK]);
    const caramel = changeChoices(recipeFor(state, 'latte-flavored-hot'), 'Caramel', state.inventory, { additions });
    expect(caramel.remove).toContain('No caramel drizzle');
    expect(caramel.add).not.toContain('Add caramel');
    const plain = changeChoices(recipeFor(state, 'latte-plain-hot'), 'Whipped topping', state.inventory, { toppings: false, additions });
    expect(plain.remove).toEqual([]);
    expect(plain.add).not.toContain('Add whipped topping');
    expect(changeChoices(recipeFor(state, 'black-coffee-hot'), null, state.inventory, { additions }).add).toEqual(additions.map((entry) => entry.name));
  });

  it('adds the latte amount for an addition', () => {
    const state = fresh();
    const additions = latteAdditions(recipeFor(state, 'latte-flavored-hot'));
    const usage = estimateUsage(withChanges(recipeFor(state, 'black-coffee-hot'), ['Add vanilla', 'Add whipped topping'], additions), state.inventory, null).usage;
    expect(usage.map((use) => use.itemId)).toEqual(expect.arrayContaining(['vanilla-syrup', 'whip']));
  });

  it('adjusts the inventory estimate', () => {
    const state = fresh();
    const recipe = withChanges(recipeFor(state, 'panther-paw-hot'), ['No whipped cream', EXTRA_SHOT, SOY_MILK]);
    const usage = used(estimateUsage(recipe, state.inventory, null));
    expect(usage.Whip).toBeUndefined();
    expect(usage['Coffee Reg']).toBe('1.47 oz');
    expect(usage['Soy Milk']).toBe('6.9 oz');
    expect(usage['Whole Milk']).toBeUndefined();
  });
});

describe('punch cards', () => {
  const sell = (state, id, options = {}) => makeSale(state, product(state, id), null, [], options);

  it('adds a $25 punch card that is not a drink button and not on the order page', () => {
    const state = fresh();
    expect(product(state, PUNCH_CARD_PRODUCT_ID)).toMatchObject({ price: 25, temperature: 'none', recipeKey: null, active: true });
    expect(state.menuItems.find((entry) => entry.id === PUNCH_CARD_MENU_ID).kind).toBe('card');
    expect(salesSlots(state, 'hot').some((slot) => slot.menuItem.id === PUNCH_CARD_MENU_ID)).toBe(false);
    expect(orderingMenu(state).items.some((item) => item.id === PUNCH_CARD_MENU_ID)).toBe(false);
  });

  it('runs once and keeps a price staff changed', () => {
    const state = fresh();
    const repriced = { ...state, products: state.products.map((entry) => entry.id === PUNCH_CARD_PRODUCT_ID ? { ...entry, price: 20 } : entry) };
    expect(migrate(repriced)).toEqual(repriced);
    const rerun = applyPunchCardUpdate({ ...repriced, settings: { ...repriced.settings, appliedUpdates: [] } });
    expect(rerun.products.filter((entry) => entry.id === PUNCH_CARD_PRODUCT_ID)).toEqual([product(repriced, PUNCH_CARD_PRODUCT_ID)]);
  });

  it('records a punched drink at $0 that still uses inventory, and never punches the treat', () => {
    const state = fresh();
    const paid = sell(state, 'panther-paw-hot');
    const punched = sell(state, 'panther-paw-hot', { punchCard: true });
    expect(punched).toMatchObject({ price: 0, punchCard: true });
    expect(punched.usage).toEqual(paid.usage);
    expect(sell(state, 'bakery-sweet-treat', { punchCard: true })).toMatchObject({ price: 2.5 });
    expect(sell(state, 'bakery-sweet-treat', { punchCard: true }).punchCard).toBeUndefined();
    expect(sell(state, 'panther-paw-hot', { punchCard: true, studentDrink: true })).toMatchObject({ studentDrink: true, price: 0 });
    expect(sell(state, 'panther-paw-hot', { punchCard: true, studentDrink: true }).punchCard).toBeUndefined();
  });

  it('counts cards apart from drinks and treats, and tracks punches still owed', () => {
    const state = fresh();
    const at = '2026-12-01T16:00:00.000Z'; // a Tuesday
    const sales = [
      sell(state, PUNCH_CARD_PRODUCT_ID, { soldAt: at }), sell(state, PUNCH_CARD_PRODUCT_ID, { soldAt: at }),
      sell(state, 'panther-paw-hot', { punchCard: true, soldAt: at }), sell(state, 'black-coffee-hot', { soldAt: at }),
      { ...sell(state, PUNCH_CARD_PRODUCT_ID, { soldAt: at }), voidedAt: at },
    ];
    const withSales = { ...state, sales };
    const report = weeklyReport(withSales, new Date(at));
    expect(report).toMatchObject({ itemsSold: 2, cardsSold: 2, punchDrinks: 1, withoutFullEstimate: 0 });
    expect(report.rows.some((row) => row.product.id === PUNCH_CARD_PRODUCT_ID)).toBe(false);
    expect(report.sales.reduce((sum, sale) => sum + sale.price, 0)).toBe(53.5);
    expect(punchCardTotals(withSales)).toEqual({ cards: 2, punches: 1, owed: 19 });
  });
});

describe('peppermint mocha and hot chocolate (Dec 2026)', () => {
  // Every other update applied, this one not yet: what an iPad has before this deploy.
  const beforeUpdate = () => {
    const seed = cloneInitialState('2026-10-01T00:00:00.000Z');
    const state = migrate({ ...seed, settings: { ...seed.settings, appliedUpdates: [PEPPERMINT_UPDATE] } });
    return { ...state, settings: { ...state.settings, monthlySpecial: 'Pumpkin Spice', appliedUpdates: state.settings.appliedUpdates.filter((id) => id !== PEPPERMINT_UPDATE) } };
  };

  it('updates the special on an iPad that has the Pumpkin Spice recipe', () => {
    const state = beforeUpdate();
    expect(state.menuItems.some((entry) => entry.id === 'hot-chocolate')).toBe(false);
    const after = applyPeppermintUpdate(state, '2026-12-03T15:00:00.000Z');
    expect(after.settings.monthlySpecial).toBe('Peppermint Mocha');
    expect(recipeFor(after, 'monthly-special-iced').versionLabel).toBe('Peppermint Mocha (Dec 2026)');
    expect(after.recipes.find((recipe) => recipe.versionId === recipeFor(state, 'monthly-special-iced').versionId).supersededAt).toBe('2026-12-03T15:00:00.000Z');
    expect(after.sales).toBe(state.sales);
  });

  it('adds a hot-only $3.50 Hot Chocolate after Hot Tea, with Plain or Peppermint', () => {
    const state = fresh();
    expect(product(state, 'hot-chocolate-hot')).toMatchObject({ price: 3.5, temperature: 'hot', options: ['Plain', 'Peppermint'], active: true });
    expect(state.products.filter((entry) => entry.menuItemId === 'hot-chocolate')).toHaveLength(1);
    const names = salesSlots(state, 'hot').map((slot) => slot.menuItem.id);
    expect(names.indexOf('hot-chocolate')).toBe(names.indexOf('hot-tea') + 1);
    expect(salesSlots(state, 'iced').find((slot) => slot.menuItem.id === 'hot-chocolate').product).toBeNull();
    expect(orderingMenu(state).items.find((item) => item.id === 'hot-chocolate').variants[0].options.map((option) => option.value)).toEqual(['Plain', 'Peppermint']);
  });

  it('counts milk, whip, marshmallows and peppermint only when chosen', () => {
    const state = fresh();
    const recipe = recipeFor(state, 'hot-chocolate-hot');
    const plain = used(estimateUsage(recipe, state.inventory, 'Plain'));
    expect(plain).toMatchObject({ 'Whole Milk': '8.9 oz', 'Hot cups': '1 each', 'Hot Cup Sleeves': '1 each', Marshmallows: '2 oz', Whip: '0.352 oz' });
    expect(plain['Monthly Special Syrup']).toBeUndefined();
    expect(used(estimateUsage(recipe, state.inventory, 'Peppermint'))['Monthly Special Syrup']).toBe('0.5 oz');
    expect(changeChoices(recipe, 'Peppermint', state.inventory).remove).toEqual(['No whipped topping', 'No mini marshmallows']);
  });

  it('leaves a special recipe staff saved, and a flavor name staff typed', () => {
    const state = beforeUpdate();
    const current = recipeFor(state, 'monthly-special-hot');
    const edited = { ...state, settings: { ...state.settings, monthlySpecial: 'Gingerbread' }, recipes: state.recipes.map((recipe) => recipe === current ? { ...recipe, savedBy: 'Staff' } : recipe) };
    const after = applyPeppermintUpdate(edited);
    expect(after.settings.monthlySpecial).toBe('Gingerbread');
    expect(after.recipes.filter((recipe) => recipe.recipeKey === 'monthly-special-hot' && !recipe.supersededAt)).toHaveLength(1);
    expect(applyPeppermintUpdate(after)).toBe(after);
  });
});
