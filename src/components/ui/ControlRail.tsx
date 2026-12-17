import type { ComponentType, SVGProps } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { BuildingIcon, BusIcon, ControlIcon, DiscoverIcon, TourIcon, WalkIcon, LayersIcon, LensIcon, OrbitIcon, ResetIcon, ZoomInIcon, ZoomOutIcon } from './icons';

interface RailButton {
  title: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  onClick: () => void;
  active?: boolean;
}

/** Vertical camera controls: zoom, reset, auto-rotate, map data panel, height-data view and the tilt-shift lens. */
export function ControlRail() {
  const isExploring = useCityStore((s) => s.isExploring);
  // The landmark drawer and the bus route panel take the same place on the right.
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen || s.busRoute !== null || s.busStop !== null || s.mappedRoute !== null || s.mappedStop !== null);
  const autoRotate = useCityStore((s) => s.autoRotate);
  const lens = useCityStore((s) => s.lens);
  const dataPanelOpen = useCityStore((s) => s.dataPanelOpen);
  const setDataPanelOpen = useCityStore((s) => s.setDataPanelOpen);
  const buildingData = useCityStore((s) => s.buildingData);
  const toggleBuildingData = useCityStore((s) => s.toggleBuildingData);
  const zoom = useCityStore((s) => s.zoom);
  const busesOn = useCityStore((s) => s.busesOn);
  const toggleBuses = useCityStore((s) => s.toggleBuses);
  const resetView = useCityStore((s) => s.resetView);
  const toggleAutoRotate = useCityStore((s) => s.toggleAutoRotate);
  const toggleLens = useCityStore((s) => s.toggleLens);
  const tour = useCityStore((s) => s.tour);
  const street = useCityStore((s) => s.street);
  const control = useCityStore((s) => s.control);
  const discoverOpen = useCityStore((s) => s.discoverOpen);
  const toggleDiscover = useCityStore((s) => s.toggleDiscover);
  const toggleTour = useCityStore((s) => s.toggleTour);
  const toggleStreet = useCityStore((s) => s.toggleStreet);
  const toggleControl = useCityStore((s) => s.toggleControl);

  const groups: RailButton[][] = [
    [
      { title: 'Zoom in', Icon: ZoomInIcon, onClick: () => zoom(0.7) },
      { title: 'Zoom out', Icon: ZoomOutIcon, onClick: () => zoom(1.4) },
    ],
    [
      { title: 'Reset camera', Icon: ResetIcon, onClick: resetView },
      { title: 'Auto-rotate', Icon: OrbitIcon, onClick: toggleAutoRotate, active: autoRotate },
    ],
    [
      { title: 'Discover places: around here, by kind, or surprise me', Icon: DiscoverIcon, onClick: toggleDiscover, active: discoverOpen },
      { title: 'Cinematic tour of the landmarks', Icon: TourIcon, onClick: toggleTour, active: tour },
      { title: 'Street level: walk with W A S D (Esc to leave)', Icon: WalkIcon, onClick: toggleStreet, active: street },
      { title: 'City Control Room', Icon: ControlIcon, onClick: toggleControl, active: control },
    ],
    [
      { title: 'Show scheduled buses', Icon: BusIcon, onClick: toggleBuses, active: busesOn },
      { title: 'Map data: terrain, buildings, imagery, roads', Icon: LayersIcon, onClick: () => setDataPanelOpen(!dataPanelOpen), active: dataPanelOpen },
      { title: 'Building height data', Icon: BuildingIcon, onClick: toggleBuildingData, active: buildingData },
      { title: 'Tilt-shift lens (close views)', Icon: LensIcon, onClick: toggleLens, active: lens },
    ],
  ];

  return (
    <div
      aria-hidden={!isExploring}
      inert={!isExploring}
      className={`glass absolute right-2.5 bottom-[104px] z-[6] flex flex-col gap-0.5 rounded-[18px] p-[5px] transition-all duration-700 ease-[var(--ease-out-soft)] md:top-1/2 md:right-6 md:bottom-auto md:-translate-y-1/2 ${
        isDrawerOpen ? 'max-md:pointer-events-none max-md:opacity-0 md:right-[464px]' : ''
      } ${isExploring ? 'opacity-100' : 'pointer-events-none translate-x-4 opacity-0'}`}
    >
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-col gap-0.5">
          {gi > 0 && <hr className="mx-2 my-[3px] h-px border-0 bg-ink/[0.06]" />}
          {group.map(({ title, Icon, onClick, active }) => (
            <button
              key={title}
              type="button"
              title={title}
              aria-label={title}
              aria-pressed={active}
              onClick={onClick}
              className={`grid h-[38px] w-[38px] place-items-center rounded-[13px] transition-colors duration-200 md:h-[42px] md:w-[42px] ${
                active ? 'bg-laterite/10 text-laterite' : 'text-ink/70 hover:bg-ink/[0.06] hover:text-ink'
              }`}
            >
              <Icon />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
