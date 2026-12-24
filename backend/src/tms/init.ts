/**
 * Run once to create your TMS sandbox tenant key.
 * Usage: ts-node src/tms/init.ts
 */
import axios from 'axios';
import { config } from '../config';

async function createTenant() {
  try {
    console.log('[TMS] Creating sandbox tenant...');
    const res = await axios.post(`${config.tms.baseUrl}/v1/sandbox/tenants`, {
      name: 'dellivery-ndr-agent',
      email: 'ndr-agent@dellivery.ai',
    });
    console.log('[TMS] Tenant created!');
    console.log('[TMS] YOUR API KEY:', res.data.api_key || res.data.key || JSON.stringify(res.data));
    console.log('\nAdd this to your .env as TMS_API_KEY=<value>');
  } catch (err: any) {
    console.error('[TMS] Failed:', err.response?.data || err.message);
  }
}

createTenant();
