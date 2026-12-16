import React, { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { price } from './domain'
import { salesSeries } from './sales'

const units = new Intl.NumberFormat('id-ID')
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const grain = { Harian: 'per jam', Mingguan: 'per hari', Bulanan: 'per hari', Tahunan: 'per bulan' }

function axisStep(max) {
  const base = Math.pow(10, Math.floor(Math.log10(Math.max(1, max / 4))))
  return [1, 2, 2.5, 5, 10].map((n) => n * base).find((n) => Number.isInteger(n) && n * 4 >= max)
}

function Chart({ series, metric }) {
  const [selection, setSelection] = useState(null)
  const max = Math.max(...series.map((p) => p[metric]))
  const selected = selection ?? series.findIndex((p) => p[metric] === max)
  const current = series[selected]
  const step = axisStep(max)
  const unit = metric === 'omzet' ? 'Rp' : 'item'
  const interval = series.length === 24 ? 4 : series.length > 24 ? 5 : 1
  return (
    <>
      <div
        className="salesPlot"
        role="group"
        aria-label={'Grafik ' + (metric === 'omzet' ? 'omzet' : 'item terjual')}
      >
        <div className="plotGrid" aria-hidden="true">
          {[4, 3, 2, 1, 0].map((n) => (
            <div key={n}>
              <span>{compact.format(step * n)}</span>
            </div>
          ))}
        </div>
        <div className={'plotBars bars' + series.length}>
          {series.map((point, i) => {
            const value = point[metric]
            const marked = i === selected
            return (
              <button
                type="button"
                key={point.label}
                aria-label={
                  point.title +
                  ', ' +
                  price(point.omzet) +
                  ', ' +
                  units.format(point.units) +
                  ' item, ' +
                  point.transactions +
                  ' transaksi'
                }
                aria-pressed={marked}
                onClick={() => setSelection(i)}
                onFocus={() => setSelection(i)}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setSelection(i)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault()
                    const next =
                      e.key === 'ArrowLeft'
                        ? e.currentTarget.previousElementSibling
                        : e.currentTarget.nextElementSibling
                    next?.focus()
                  }
                }}
                tabIndex={marked ? 0 : -1}
              >
                <span
                  className="barFill"
                  style={{ height: value ? 'max(3px, ' + (value * 100) / (4 * step) + '%)' : '0' }}
                />
                {i % interval === 0 && <span className="barTick">{point.label}</span>}
              </button>
            )
          })}
        </div>
        <small className="axisUnit">{unit}</small>
      </div>
      <div className="pointReadout" aria-live="polite">
        <span className="pointPicker">
          <button
            type="button"
            aria-label="Titik sebelumnya"
            disabled={selected === 0}
            onClick={() => setSelection(selected - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          {current.title}
          <button
            type="button"
            aria-label="Titik berikutnya"
            disabled={selected === series.length - 1}
            onClick={() => setSelection(selected + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </span>
        <b>{price(current.omzet)}</b>
        <span>{units.format(current.units)} item</span>
        <span>{units.format(current.transactions)} transaksi</span>
      </div>
    </>
  )
}

export function SalesChart({ rows, period, products, item, chooseItem }) {
  const [metric, setMetric] = useState('omzet')
  const series = salesSeries(rows, period)
  return (
    <div className="panel chartPanel">
      <div className="spread wrap chartHead">
        <h3>Penjualan {grain[period.type]}</h3>
        <select value={item} aria-label="Produk di laporan" onChange={(e) => chooseItem(e.target.value)}>
          <option value="">Semua item</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="metricSwitch" role="group" aria-label="Ukuran penjualan">
        {[
          ['omzet', 'Omzet'],
          ['units', 'Item terjual'],
        ].map(([value, label]) => (
          <button key={value} aria-pressed={metric === value} onClick={() => setMetric(value)}>
            {label}
          </button>
        ))}
      </div>
      {rows.length ? (
        <Chart key={[period.type, period.first, metric, item].join('-')} {...{ series, metric }} />
      ) : (
        <div className="chartEmpty">
          <b>Belum ada transaksi selesai{item ? ' untuk item ini' : ''}</b>
          <p>Pilih periode lain atau selesaikan pesanan di menu Pesanan.</p>
        </div>
      )}
    </div>
  )
}

export function BestItems({ products, chooseItem, selected }) {
  const [expanded, setExpanded] = useState(false)
  const sold = products.filter((p) => p.units)
  return (
    <div className="panel bestItems">
      <div className="spread">
        <h3>Item terlaris</h3>
        {selected && (
          <button className="link" onClick={() => chooseItem('')}>
            Semua item
          </button>
        )}
      </div>
      <p>Berdasarkan jumlah terjual di periode ini</p>
      {sold.length ? (
        <div className="rankedList">
          {sold.slice(0, expanded ? sold.length : 5).map((p, i) => (
            <button
              key={p.id}
              aria-pressed={p.id === selected}
              onClick={() => chooseItem(p.id === selected ? '' : p.id)}
            >
              <span className="rankNum">{String(i + 1).padStart(2, '0')}</span>
              <span className="grow">
                <span className="rankName">{p.name}</span>
                <span className="meter">
                  <span style={{ width: (p.units / sold[0].units) * 100 + '%' }} />
                </span>
              </span>
              <span className="rankValue">
                {units.format(p.units)} item<small>{price(p.omzet)}</small>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="chartEmpty">Peringkat muncul setelah ada pesanan selesai.</p>
      )}
      {sold.length > 5 && (
        <button className="link" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Ringkas' : 'Lihat semua item'}
        </button>
      )}
    </div>
  )
}
