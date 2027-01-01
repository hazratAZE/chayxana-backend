import type { DominoTile } from "../shared/DominoTile.js";

export type Domino365PortId =
  | "left"
  | "right"
  | "spinner-branch-1"
  | "spinner-branch-2";

export interface Domino365OpenEnd {
  id: string;
  value: number;
  sourceTileId: string;
  portId: Domino365PortId;
  countsForSpinnerActivation: boolean;
}

export interface Domino365DoubleCandidate {
  tileId: string;
  value: number;
  connectedSides: number;
}

export interface Domino365Spinner {
  tileId: string;
  value: number;
  activatedAtTileCount: number;
}

export interface Domino365PlacedTile {
  tile: DominoTile;
  connectedEndId: string | null;
  matchedValue: number | null;
  freeValue: number | null;
  attachment: Domino365TileAttachment | null;
}

export interface Domino365TileAttachment {
  parentTileId: string;
  parentPortId: Domino365PortId;
  tilePortId: "left" | "right";
}

export interface Domino365Board {
  tiles: Domino365PlacedTile[];
  openEnds: Domino365OpenEnd[];
  doubleCandidates: Record<string, Domino365DoubleCandidate>;
  spinner: Domino365Spinner | null;
  nextEndNumber: number;
}

export function getDomino365LayoutOrder(board: Domino365Board): string[] {
  if (board.tiles.length === 0) return [];
  if (board.spinner !== null) return [];

  const indexById = new Map(
    board.tiles.map((placed, index) => [placed.tile.id, index])
  );
  const neighbors = new Map<string, string[]>(
    board.tiles.map((placed): [string, string[]] => [placed.tile.id, []])
  );
  let hasBranch = false;

  for (const placed of board.tiles) {
    const attachment = placed.attachment;
    if (!attachment) continue;
    if (attachment.parentPortId.startsWith("spinner-branch-")) {
      hasBranch = true;
    }
    if (!indexById.has(attachment.parentTileId)) continue;
    neighbors.get(placed.tile.id)?.push(attachment.parentTileId);
    neighbors.get(attachment.parentTileId)?.push(placed.tile.id);
  }

  if (hasBranch) return [];

  const degree = [...neighbors.values()].map((items) => items.length);
  if (degree.some((count) => count > 2)) return [];

  const rootId = board.tiles[0].tile.id;
  const rootNeighbors = neighbors.get(rootId) ?? [];
  let startId: string;

  if (rootNeighbors.length === 1) {
    startId = rootId;
  } else if (rootNeighbors.length === 2) {
    const leftNeighbor = rootNeighbors.find((neighborId) => {
      const child = board.tiles.find((placed) => placed.tile.id === neighborId);
      return (
        child?.attachment?.parentTileId === rootId &&
        child.attachment.parentPortId === "left"
      );
    });

    startId = leftNeighbor ?? rootNeighbors[0] ?? rootId;
  } else {
    const endpoints = board.tiles
      .filter((placed) => (neighbors.get(placed.tile.id)?.length ?? 0) === 1)
      .sort(
        (a, b) =>
          (indexById.get(a.tile.id) ?? 0) -
          (indexById.get(b.tile.id) ?? 0)
      );
    startId = endpoints[0]?.tile.id ?? rootId;
  }

  const order: string[] = [];
  let previousId: string | null = null;
  let currentId: string | null = startId;
  const visited = new Set<string>();

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    order.push(currentId);
    const nextId =
      (neighbors.get(currentId) ?? []).find(
        (neighborId) => neighborId !== previousId
      ) ?? null;
    previousId = currentId;
    currentId = nextId;
  }

  return order.length === board.tiles.length ? order : [];
}

export function createDomino365Board(): Domino365Board {
  return {
    tiles: [],
    openEnds: [],
    doubleCandidates: {},
    spinner: null,
    nextEndNumber: 1,
  };
}

function createOpenEnd(
  board: Domino365Board,
  value: number,
  sourceTileId: string,
  portId: Domino365PortId,
  countsForSpinnerActivation: boolean
): Domino365OpenEnd {
  return {
    id: `end-${board.nextEndNumber++}`,
    value,
    sourceTileId,
    portId,
    countsForSpinnerActivation,
  };
}

function cloneBoard(board: Domino365Board): Domino365Board {
  return {
    tiles: board.tiles.map((item) => ({
      ...item,
      tile: { ...item.tile },
      attachment: item.attachment
        ? { ...item.attachment }
        : null,
    })),
    openEnds: board.openEnds.map((end) => ({ ...end })),
    doubleCandidates: Object.fromEntries(
      Object.entries(board.doubleCandidates).map(([id, candidate]) => [
        id,
        { ...candidate },
      ])
    ),
    spinner: board.spinner ? { ...board.spinner } : null,
    nextEndNumber: board.nextEndNumber,
  };
}

function validateTile(tile: DominoTile): void {
  if (
    !Number.isInteger(tile.left) ||
    !Number.isInteger(tile.right) ||
    tile.left < 0 ||
    tile.left > 6 ||
    tile.right < 0 ||
    tile.right > 6
  ) {
    throw new Error("Invalid domino tile");
  }
}

export function canPlaceDomino365Tile(
  board: Domino365Board,
  tile: DominoTile,
  endId?: string
): boolean {
  if (board.tiles.length === 0) {
    return endId === undefined;
  }

  if (!endId) return false;

  const end = board.openEnds.find((item) => item.id === endId);

  if (!end) return false;

  return tile.left === end.value || tile.right === end.value;
}

export function placeDomino365Tile(
  board: Domino365Board,
  tile: DominoTile,
  endId?: string,
  { allowSpinner = true }: { allowSpinner?: boolean } = {}
): Domino365Board {
  validateTile(tile);

  const next = cloneBoard(board);
  const isDouble = tile.left === tile.right;

  // First tile
  if (next.tiles.length === 0) {
    if (endId !== undefined) {
      throw new Error("First tile does not require an end ID");
    }

    next.tiles.push({
      tile: { ...tile },
      connectedEndId: null,
      matchedValue: null,
      freeValue: null,
      attachment: null,
    });

    if (isDouble) {
      next.doubleCandidates[tile.id] = {
        tileId: tile.id,
        value: tile.left,
        connectedSides: 0,
      };
    }

    next.openEnds.push(
      createOpenEnd(next, tile.left, tile.id, "left", isDouble),
      createOpenEnd(next, tile.right, tile.id, "right", isDouble)
    );

    return next;
  }

  if (!endId) {
    throw new Error("An open end must be selected");
  }

  const endIndex = next.openEnds.findIndex(
    (item) => item.id === endId
  );

  if (endIndex === -1) {
    throw new Error("Selected end does not exist");
  }

  const end = next.openEnds[endIndex];

  let matchedValue: number;
  let freeValue: number;
  let tilePortId: "left" | "right";
  let freePortId: "left" | "right";

  if (tile.left === end.value) {
    matchedValue = tile.left;
    freeValue = tile.right;
    tilePortId = "left";
    freePortId = "right";
  } else if (tile.right === end.value) {
    matchedValue = tile.right;
    freeValue = tile.left;
    tilePortId = "right";
    freePortId = "left";
  } else {
    throw new Error("Tile does not match selected end");
  }

  // Remove the consumed end.
  next.openEnds.splice(endIndex, 1);

  // Connect the previous double candidate.
  if (end.countsForSpinnerActivation) {
    const candidate = next.doubleCandidates[end.sourceTileId];

    if (candidate) {
      candidate.connectedSides++;

      // The first double connected on both sides becomes spinner.
      if (
        allowSpinner &&
        candidate.connectedSides >= 2 &&
        next.spinner === null
      ) {
        next.spinner = {
          tileId: candidate.tileId,
          value: candidate.value,
          activatedAtTileCount: next.tiles.length + 1,
        };

        // Activate the other two ends of the spinner.
        next.openEnds.push(
          createOpenEnd(
            next,
            candidate.value,
            candidate.tileId,
            "spinner-branch-1",
            false
          ),
          createOpenEnd(
            next,
            candidate.value,
            candidate.tileId,
            "spinner-branch-2",
            false
          )
        );
      }
    }
  }

  // Add the placed tile.
  next.tiles.push({
    tile: { ...tile },
    connectedEndId: endId,
    matchedValue,
    freeValue,
    attachment: {
      parentTileId: end.sourceTileId,
      parentPortId: end.portId,
      tilePortId,
    },
  });

  // A newly placed double can become a spinner candidate.
  if (isDouble) {
    next.doubleCandidates[tile.id] = {
      tileId: tile.id,
      value: tile.left,
      connectedSides: 1,
    };
  }

  // Create the new open end.
  next.openEnds.push(
    createOpenEnd(next, freeValue, tile.id, freePortId, isDouble)
  );

  return next;
}

export function getDomino365OpenEndsTotal(
  board: Domino365Board
): number {
  const activeSpinnerBranches = new Set<Domino365PortId>();

  if (board.spinner) {
    for (const placed of board.tiles) {
      const attachment = placed.attachment;
      if (
        attachment?.parentTileId === board.spinner.tileId &&
        attachment.parentPortId.startsWith("spinner-branch-")
      ) {
        activeSpinnerBranches.add(attachment.parentPortId);
      }
    }
  }

  return board.openEnds.reduce((total, end) => {
    const isUnusedSpinnerBranch =
      end.portId.startsWith("spinner-branch-") &&
      !activeSpinnerBranches.has(end.portId);
    if (isUnusedSpinnerBranch) return total;

    const candidate = board.doubleCandidates[end.sourceTileId];
    const isExposedDoubleEnd =
      !end.portId.startsWith("spinner-branch-") &&
      candidate !== undefined &&
      candidate.connectedSides === 1;

    return total + (isExposedDoubleEnd ? end.value * 2 : end.value);
  }, 0);
}
