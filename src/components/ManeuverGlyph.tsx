import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Bike,
  Car,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Footprints,
  Undo2,
} from 'lucide-react';
import type { TravelModeOption } from '../types/navigation';

interface ManeuverGlyphProps {
  maneuver: string;
  travelMode: TravelModeOption;
  isLastStep?: boolean;
  className?: string;
}

export function ManeuverGlyph({
  maneuver,
  travelMode,
  isLastStep = false,
  className = 'h-8 w-8',
}: ManeuverGlyphProps) {
  if (isLastStep || maneuver === 'DESTINATION') {
    return <Flag className={className} aria-hidden="true" />;
  }

  switch (maneuver) {
    case 'TURN_LEFT':
    case 'TURN_SHARP_LEFT':
      return <CornerUpLeft className={className} aria-hidden="true" />;
    case 'TURN_SLIGHT_LEFT':
    case 'RAMP_LEFT':
    case 'FORK_LEFT':
      return <ArrowUpLeft className={className} aria-hidden="true" />;
    case 'TURN_RIGHT':
    case 'TURN_SHARP_RIGHT':
      return <CornerUpRight className={className} aria-hidden="true" />;
    case 'TURN_SLIGHT_RIGHT':
    case 'RAMP_RIGHT':
    case 'FORK_RIGHT':
      return <ArrowUpRight className={className} aria-hidden="true" />;
    case 'UTURN_LEFT':
    case 'UTURN_RIGHT':
      return <Undo2 className={className} aria-hidden="true" />;
    case 'DEPART':
      if (travelMode === 'WALKING') {
        return <Footprints className={className} aria-hidden="true" />;
      }
      if (travelMode === 'CYCLING') {
        return <Bike className={className} aria-hidden="true" />;
      }
      return <Car className={className} aria-hidden="true" />;
    default:
      return <ArrowUp className={className} aria-hidden="true" />;
  }
}
