import { defineUi } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineUi(shared, (api) => ({
  modules: [{ id: 'list', place: 'rail', title: 'Admin rights', component: () => <api.AdminRights part="list" />, header: () => <api.AdminRights part="count" />, menu: api.adminMenu, ofPc: true }],
}));
