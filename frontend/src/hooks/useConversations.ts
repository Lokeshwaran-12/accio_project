import { useState, useEffect, useCallback } from 'react';
import { api, Conversation } from '../api';

export function useConversations(filter: string, search: string) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const params: Record<string, string> = { limit: '1000' };
      if (filter && filter !== 'all') params.status = filter;
      const data = await api.getConversations(params);
      let list = data.conversations;
      if (search) {
        const q = search.toLowerCase();
        list = list.filter(c =>
          c.awb.toLowerCase().includes(q) ||
          (c.customer_name || '').toLowerCase().includes(q) ||
          (c.ndr_reason || '').toLowerCase().includes(q)
        );
      }
      setConversations(list);
      setTotal(data.total);
    } catch {}
    setLoading(false);
  }, [filter, search]);

  useEffect(() => {
    setLoading(true);
    refresh();
    const id = setInterval(refresh, 8000);
    return () => clearInterval(id);
  }, [refresh]);

  return { conversations, total, loading, refresh };
}
