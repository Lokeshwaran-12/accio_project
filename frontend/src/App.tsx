import { useState } from 'react';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { ConversationList } from './components/ConversationList';
import { DetailPanel } from './components/DetailPanel';
import { useMetrics } from './hooks/useMetrics';
import { useConversations } from './hooks/useConversations';

export default function App() {
  const [filter, setFilter]   = useState('all');
  const [search, setSearch]   = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const metrics = useMetrics(15000);
  const { conversations, loading, refresh } = useConversations(filter, search);

  const handleSelect = (id: string) => {
    setSelected(prev => prev === id ? null : id);
  };

  const handleFilterChange = (key: string) => {
    setFilter(key);
    setSelected(null);
  };

  return (
    <div className="app">
      <TopBar metrics={metrics} />
      <div className="workspace">
        <Sidebar
          active={filter}
          conversations={conversations}
          onSelect={handleFilterChange}
        />
        <div className={`main ${selected ? 'split' : ''}`}>
          <ConversationList
            conversations={conversations}
            loading={loading}
            selected={selected}
            search={search}
            onSearch={setSearch}
            onSelect={handleSelect}
            onRefresh={refresh}
          />
          {selected && (
            <DetailPanel
              conversationId={selected}
              onClose={() => setSelected(null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
