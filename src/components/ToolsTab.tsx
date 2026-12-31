import { useState } from 'react';
import { Cog, Gauge, Timer, Wrench } from 'lucide-react';
import { ExtraTools } from './tools/ExtraTools';
import { GearsTool } from './tools/GearsTool';
import { MechanicsTool } from './tools/MechanicsTool';
import { PressureTool } from './tools/PressureTool';

type ToolSection = 'pressure' | 'gears' | 'mechanics' | 'training';

export function ToolsTab() {
  const [section, setSection] = useState<ToolSection>('pressure');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 vh-surface-alt p-1 rounded-2xl">
        {(
          [
            { id: 'pressure', label: 'Шины', icon: Gauge },
            { id: 'gears', label: 'Передачи', icon: Cog },
            { id: 'mechanics', label: 'Механика', icon: Wrench },
            { id: 'training', label: 'Таймер', icon: Timer },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSection(tab.id)}
              className="h-10 rounded-xl text-[10px] font-extrabold flex flex-col items-center justify-center gap-0.5 transition"
              style={{
                backgroundColor: active ? 'var(--vh-surface)' : 'transparent',
                color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                border: active ? '1px solid var(--vh-border)' : '1px solid transparent',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {section === 'pressure' && <PressureTool />}
      {section === 'gears' && <GearsTool />}
      {section === 'mechanics' && <MechanicsTool />}
      {section === 'training' && <ExtraTools />}
    </div>
  );
}
