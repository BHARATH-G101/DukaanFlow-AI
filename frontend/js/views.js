// All screens and their click actions, gathered from the view modules.
import { state, refreshView } from './lib.js';
import { today, actions as todayActions } from './v/today.js';
import { sell, actions as sellActions } from './v/sell.js';
import { stock, product, actions as stockActions } from './v/stock.js';
import { buy, actions as buyActions, cartCount } from './v/buy.js';
import { orders, actions as orderActions } from './v/orders.js';
import { moneyView, reports, actions as moneyActions } from './v/money.js';
import { khata, suppliers, actions as peopleActions } from './v/people.js';
import { network, actions as networkActions } from './v/network.js';
import { copilot, chatHTML, mountChat, actions as assistantActions } from './v/assistant.js';
import { importView, storeView, admin, actions as settingsActions } from './v/settings.js';

export const views = {
  today, sell, stock, product, buy, orders, money: moneyView, reports,
  khata, suppliers, network, copilot, import: importView, store: storeView, admin
};

export const actions = {
  filter(el) { state.filters[el.dataset.group] = el.dataset.value; refreshView(); },
  ...todayActions, ...sellActions, ...stockActions, ...buyActions, ...orderActions, ...moneyActions,
  ...peopleActions, ...networkActions, ...assistantActions, ...settingsActions
};

export { chatHTML, mountChat, cartCount };
