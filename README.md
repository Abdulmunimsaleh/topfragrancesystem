# Perfume Sales & Profit Tracking System

A mobile-first, offline-ready web application for tracking perfume decant sales, costs, and profit using only HTML5, CSS3, and vanilla JavaScript with LocalStorage persistence.

## How to Open & Use
1. Open `index.html` directly in any modern browser (Chrome, Edge, Safari, Firefox) — no server or build step required.
2. **Perfumes tab**: Configure default Selling Price and Profit per category and size (`Unit Cost = Selling Price − Unit Profit`). Add up to 100 perfumes, with optional per-perfume price overrides.
3. **Sell tab**: Record daily sales quickly with `+` / `−` steppers or numeric keypad input. Switch dates using Previous/Next/Today or the date picker. Enter optional Cash & Mobile Money received for daily reconciliation.
4. **Dashboard, Summary & Monthly tabs**: View real-time revenue, cost, profit, margin %, category breakdowns, top products, and day-by-day monthly logs. Click any day in Monthly to open and edit it in Sell.
5. **Settings tab**: Configure business name, currency symbol, decimal places, export/import JSON backups, load optional sample data, or reset all data.

## Business Rules
- **Single Source of Truth**: All reports (Dashboard, Sell Daily Summary, Summary, Monthly) are computed directly from `sales` records via `calc.js`.
- **Item Counting**: One sale unit = one sellable item at a given size (e.g., `3ml dozen` sold once = 1 item sold; `3ml + 6ml combo` sold once = 1 item sold).
- **Historical Price Snapshots**: When a sale line's quantity goes from `0` to `> 0`, the current effective `unitPrice`, `unitCost`, and labels are saved as a snapshot on that date. Future price changes never alter past sales.
- **Archiving**: Perfumes with sales history cannot be permanently deleted; they are archived so historical reports remain intact.

## Data Structure & Backup
- All data is stored under one LocalStorage key: `perfumeTracker.v1` with schema `version: 1`.
- Dates are stored as local `YYYY-MM-DD` strings (never UTC-shifted).
- Use **Settings → Export Data (JSON)** to download `perfume-tracker-backup-YYYY-MM-DD.json`. Use **Import Data** to preview and either **Merge** (preserving existing dates) or **Replace** all data.
