import type { ReactNode } from 'react';
import { basename, formatBytes, formatCount, formatDuration } from '../lib/format';
import type { CarrierInfo } from '../lib/tauri';
import { IconButton } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';

const LAYOUT: Record<string, string> = { gray: 'Gray', 'gray-alpha': 'Gray and alpha', rgb: 'RGB', rgba: 'RGB and alpha' };

export function CarrierName({ path, info, onClear, compact }: { path: string; info: CarrierInfo; onClear?: () => void; compact?: boolean }) {
  return (
    <div className={`stage-file ${compact ? 'is-compact' : ''}`}>
      <Icon name={info.kind === 'image' ? 'image' : 'wave'} />
      <Tooltip label={path} side="top">
        <span className="stage-file-name" tabIndex={0}>
          {basename(path)}
        </span>
      </Tooltip>
      {onClear && <IconButton icon="x" label="Remove the carrier" size="sm" side="top" onClick={onClear} />}
    </div>
  );
}

export function carrierFacts(info: CarrierInfo): { label: string; value: ReactNode }[] {
  if (info.kind === 'image') {
    return [
      { label: info.format.toUpperCase(), value: `${info.width} × ${info.height}` },
      { label: 'Channels', value: LAYOUT[info.layout ?? 'rgb'] ?? info.layout },
      { label: 'File', value: formatBytes(info.file_bytes) },
    ];
  }
  const seconds = (info.frames ?? 0) / (info.sample_rate || 1);
  return [
    { label: info.format.toUpperCase(), value: `${info.bits_per_sample}-bit` },
    { label: 'Rate', value: `${((info.sample_rate ?? 0) / 1000).toFixed(1)} kHz` },
    { label: info.channels === 1 ? 'Mono' : `${info.channels} ch`, value: formatDuration(seconds) },
    { label: 'Samples', value: formatCount(info.slots) },
  ];
}

export function Facts({ info }: { info: CarrierInfo }) {
  return (
    <div className="stage-bar-meta">
      {carrierFacts(info).slice(0, 3).map((f) => (
        <span key={f.label} className="fact">
          <span>{f.label}</span>
          <b className="num">{f.value}</b>
        </span>
      ))}
    </div>
  );
}
