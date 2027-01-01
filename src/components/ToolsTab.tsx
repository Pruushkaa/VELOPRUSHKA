import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Cog, Gauge, Timer, Wrench } from 'lucide-react';
import { hapticLight, springSmooth, springSnappy, tapScale } from '../lib/motion';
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
            <motion.button
              key={tab.id}
              whileTap={tapScale}
              onClick={() => {
                if (section !== tab.id) hapticLight();
                setSection(tab.id);
              }}
              className="relative h-10 rounded-xl text-[10px] font-extrabold flex flex-col items-center justify-center gap-0.5 transition-colors"
              style={{
                color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
              }}
            >
              {active && (
                <motion.span
                  layoutId="tools-tab-indicator"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--vh-surface)',
                    borderColor: 'var(--vh-border)',
                  }}
                />
              )}
              <Icon className="w-3.5 h-3.5 relative z-10" />
              <span className="relative z-10">{tab.label}</span>
            </motion.button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={section}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={springSmooth}
          style={{ willChange: 'transform, opacity' }}
        >
          {section === 'pressure' && <PressureTool />}
          {section === 'gears' && <GearsTool />}
          {section === 'mechanics' && <MechanicsTool />}
          {section === 'training' && <ExtraTools />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
