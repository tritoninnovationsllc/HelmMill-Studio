export type UnitMode = 'mm' | 'in';

export type ViewMode = 'design' | 'blueprint' | 'toolpaths' | 'rendering';

export type SwitchShape = 'rocker' | 'circle';

export type EngravingFontId =
  | 'block'
  | 'futura'
  | 'helvetica'
  | 'arial'
  | 'condensed'
  | 'extended'
  | 'italic'
  | 'serif'
  | 'stencil';

export type MaterialId =
  | 'black-acrylic'
  | 'black-anodized'
  | 'gloss-black-anodized'
  | 'red-anodized'
  | 'blue-anodized'
  | 'brushed-aluminum'
  | 'carbon-fiber'
  | 'white-hdpe'
  | 'navy-laminate'
  | 'black-white-laminate'
  | 'brushed-brass'
  | 'teak-wood';

export type MountingPattern = 'none' | '4-corner' | '6-hole';

export interface SwitchElement {
  id: string;
  shape: SwitchShape;
  presetId: string;
  /** Center X coordinate in mm relative to panel left edge (0..plate.width) */
  x: number;
  /** Center Y coordinate in mm relative to panel top edge (0..plate.height) */
  y: number;
  /** Cutout width in mm (used for rocker) */
  width: number;
  /** Cutout height in mm (used for rocker) */
  height: number;
  /** Corner radius in mm (used for rocker) */
  cornerRadius: number;
  /** Cutout diameter in mm (used for circle) */
  diameter: number;
  /** Rotation in degrees (0 or 90) */
  rotation: 0 | 90;
  /** Primary engraved label text underneath switch hole */
  label: string;
  /** Optional secondary engraved line (e.g. "15A" or "AUTO/MAN") */
  subLabel: string;
  /** Engraving font style */
  labelFont?: EngravingFontId;
  /** Render engraved label text as bold (double-offset CNC pass) */
  labelBold?: boolean;
  /** Engraving font cap height in mm */
  labelHeight: number;
  /** Distance from bottom edge of hole to top of label text in mm */
  labelOffset: number;
  /** Extra letter tracking multiplier (0 = normal) */
  letterSpacing: number;
  /** Optional engraved horizontal rule between hole and label */
  showUnderline: boolean;
  /** Optional engraved outer bezel outline around switch & label */
  showFrame: boolean;
  /** Optional placement: below (default) or above */
  labelPosition: 'below' | 'above';
  /** Enable push-to-reset marine circuit breaker mounting hole below switch cutout */
  breakerEnabled?: boolean;
  /** Radial (center-to-center) offset downward from switch cutout center to breaker hole center in mm */
  breakerOffset?: number;
  /** Push-to-reset breaker mounting hole diameter in mm (default 10.0 mm for 3/8" bushing) */
  breakerDiameter?: number;
}

export interface PlateConfig {
  name: string;
  /** Overall plate width in mm */
  width: number;
  /** Overall plate height in mm */
  height: number;
  /** Material thickness in mm */
  thickness: number;
  /** Outer corner radius in mm */
  cornerRadius: number;
  /** Visual material finish */
  materialId: MaterialId;
  /** Mounting hole pattern */
  mountingPattern: MountingPattern;
  /** Mounting hole diameter in mm */
  mountingHoleDiameter: number;
  /** Center distance of mounting holes from plate edges in mm */
  mountingInset: number;
  /** Include standard countersink on mounting screw clearance holes */
  mountingCountersink: boolean;
  /** Standard countersink major diameter in mm (derived from selected screw size when unset) */
  mountingCountersinkDiameter?: number;
  /** Standard countersink included angle in degrees (82° ASME inch / 90° ISO metric) */
  mountingCountersinkAngle?: 82 | 90;
  /** Optional engraved decorative border inset around entire plate */
  borderEnabled: boolean;
  /** Border inset distance in mm from plate outer edge */
  borderInset: number;
  /** Optional engraved panel title at top center */
  headerTitle: string;
  /** Header title font height in mm */
  headerHeight: number;
  /** Default/header engraving font style */
  headerFont?: EngravingFontId;
  /** Render header title & default panel text as bold */
  headerBold?: boolean;
}

export interface CamSettings {
  /** Engraving bit diameter / effective tip width in mm */
  engraveToolDiameter: number;
  /** Engraving depth below top surface (positive mm) */
  engraveDepth: number;
  /** Engraving XY feed rate in mm/min */
  engraveFeed: number;
  /** Engraving Z plunge rate in mm/min */
  engravePlunge: number;
  /** Engraving spindle RPM */
  engraveRpm: number;

  /** Enable beveled outer perimeter chamfer pass */
  chamferEnabled?: boolean;
  /** Chamfering bit outer diameter in mm (e.g. 6.35 mm = 1/4") */
  chamferToolDiameter?: number;
  /** Chamfering bit flat tip diameter in mm (0 for pointed V-bit) */
  chamferTipDiameter?: number;
  /** Included angle of chamfering bit in degrees (e.g. 90° for a 45° bevel) */
  chamferAngle?: number;
  /** Chamfer vertical bevel depth below top surface (positive mm) */
  chamferDepth?: number;
  /** Chamfer XY feed rate in mm/min */
  chamferFeed?: number;
  /** Chamfer Z plunge rate in mm/min */
  chamferPlunge?: number;
  /** Chamfer spindle RPM */
  chamferRpm?: number;

  /** Cutting end mill diameter in mm (e.g. 3.175 mm = 1/8") */
  cutToolDiameter: number;
  /** Depth of cut per pass in mm */
  cutStepdown: number;
  /** Extra depth below material thickness to cut cleanly through (mm) */
  cutThroughExtra: number;
  /** Cutting XY feed rate in mm/min */
  cutFeed: number;
  /** Cutting Z plunge rate in mm/min */
  cutPlunge: number;
  /** Cutting spindle RPM */
  cutRpm: number;

  /** Rapid clearance Z height above stock surface in mm */
  safeZ: number;
  /** Include holding tabs on outer plate perimeter cutout */
  useTabs: boolean;
  /** Number of holding tabs on outer perimeter (4 = centered on each side, 6 = 2 per long side & 1 per short side) */
  tabCount?: 4 | 6;
  /** Holding tab width in mm */
  tabWidth: number;
  /** Holding tab thickness remaining at bottom in mm */
  tabHeight: number;
  /** Include mounting hole cutouts in G-code */
  cutMountingHoles: boolean;
  /** Include outer perimeter cutout in G-code */
  cutPerimeter: boolean;
  /** Stock width (X) in mm for machining and work-zero reference */
  stockWidth?: number;
  /** Stock height (Y) in mm for machining and work-zero reference */
  stockHeight?: number;
  /** Center the finished panel automatically inside the stock */
  stockCentered?: boolean;
  /** Distance from stock left edge to panel left edge in mm (when not centered) */
  stockOffsetX?: number;
  /** Distance from stock bottom/front edge to panel bottom edge in mm (when not centered) */
  stockOffsetY?: number;
  /** Origin placement: always relative to the stock (never the finished panel) */
  origin: 'bottom-left' | 'center';
  /** How stock (and panel) is positioned on the Makera Z1 bed */
  bedPlacement?: 'centered' | 'anchor';
  /** Global X coordinate (mm) of the bed anchor point from the bottom-left corner of the Z1 bed (0 = left edge) */
  bedAnchorX?: number;
  /** Global Y coordinate (mm) of the bed anchor point from the bottom-left corner of the Z1 bed (0 = bottom edge) */
  bedAnchorY?: number;
}

export interface PanelCustomerInfo {
  name?: string;
  email?: string;
  boatModel?: string;
  notes?: string;
  submittedAt?: string;
}

export interface PanelProject {
  id: string;
  updatedAt: string;
  plate: PlateConfig;
  switches: SwitchElement[];
  cam: CamSettings;
  customer?: PanelCustomerInfo;
}

export interface SwitchPreset {
  id: string;
  shape: SwitchShape;
  name: string;
  shortLabel: string;
  width: number;
  height: number;
  cornerRadius: number;
  diameter: number;
  notes: string;
}

export interface MaterialSpec {
  id: MaterialId;
  name: string;
  shortName: string;
  surface: string;
  surfaceSecondary: string;
  stroke: string;
  engraveColor: string;
  cutoutEdge: string;
  defaultEngraveDepth: number;
  defaultEngraveFeed: number;
  defaultEngravePlunge: number;
  defaultEngraveRpm: number;
  defaultCutFeed: number;
  defaultCutPlunge: number;
  defaultCutStepdown: number;
  defaultCutRpm: number;
  description: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export type Polyline = Point2D[];

export type ToolpathOpKind = 'engrave' | 'cutout' | 'mounting' | 'chamfer' | 'countersink' | 'perimeter';

export interface ToolpathSegment {
  id: string;
  kind: ToolpathOpKind;
  label: string;
  points: Polyline;
  closed: boolean;
  /** Number of Z passes */
  passes: number;
  /** Total target depth (positive mm) */
  depth: number;
  /** Holding tab intervals along closed perimeter (0..1 fraction) */
  hasTabs?: boolean;
}

export interface ComputedJobStats {
  totalCutDistanceMm: number;
  totalRapidDistanceMm: number;
  estimatedMinutes: number;
  engraveCount: number;
  cutoutCount: number;
  mountingCount: number;
  fitsMakeraZ1: boolean;
  exceedsX: boolean;
  exceedsY: boolean;
  stockFitsPlate: boolean;
  stockWidthMm: number;
  stockHeightMm: number;
  minEdgeClearanceMm: number;
  overlappingCount: number;
  outOfBoundsCount: number;
}
