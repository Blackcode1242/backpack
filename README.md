# Backpack — Owlbear Rodeo Inventory

An Owlbear Rodeo inventory extension inspired by spatial survival-game inventories.

## First development milestone

- Three visual containers: Adventurer backpack, Tactical backpack, and Hard case.
- Configurable 8×8 grid with item footprints, rotation, collision checks, and placement validation.
- Per-player inventory data stored in that player's Owlbear metadata.
- Game Master inventory administration through directed broadcast commands that the target player's client applies to its own metadata.
- Item-bank integration contract for the existing `itens-e-inventarios` extension.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm run build
```

Install the local extension in Owlbear Rodeo using the local manifest served by Vite.

Production manifest:
`https://blackcode1242.github.io/backpack/manifest.json`
