import React, { useLayoutEffect, useRef } from 'react'

export function ProductGrid({ children }) {
  const grid = useRef(null)
  const last = useRef(new Map())
  const sequence = children.map((child) => child.key).join('|')

  useLayoutEffect(() => {
    const el = grid.current
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const positions = new Map()
    const cards = Array.from(el.children)
    const observer =
      !reduced.matches &&
      window.IntersectionObserver &&
      new IntersectionObserver(
        (entries) => {
          let index = 0
          for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) continue
            observer.unobserve(target)
            target.style.setProperty('--delay', Math.min(index++, 3) * 55 + 'ms')
            target.dataset.motion = 'enter'
          }
        },
        { rootMargin: '0px 0px 24px' },
      )

    // Measure once per change of order. Polling the same results won't replay the entrance.
    for (const card of cards) {
      const old = last.current.get(card)
      const pos = { x: card.offsetLeft, y: card.offsetTop + el.offsetTop, width: card.offsetWidth }
      positions.set(card, pos)
      if (old?.move?.playState === 'running') {
        // Continue from the visible position when a second filter interrupts a slide.
        const [dx, dy] = getComputedStyle(card).translate.split(' ').map(parseFloat)
        old.x += dx || 0
        old.y += dy || 0
      }
    }
    for (const [card, pos] of positions) {
      const old = last.current.get(card)
      old?.move?.cancel()
      if (!observer) {
        delete card.dataset.motion
      } else if (!old || card.dataset.motion === 'pending') {
        card.dataset.motion = 'pending'
        observer.observe(card)
      } else if (old.width === pos.width && (old.x !== pos.x || old.y !== pos.y)) {
        const dx = old.x - pos.x
        const dy = old.y - pos.y
        // A long jump across several rows would obscure other products.
        if (Math.abs(dy) > window.innerHeight) continue
        pos.move = card.animate?.([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0px 0px' }], {
          duration: 390,
          easing: 'cubic-bezier(.22, 1, .36, 1)',
        })
      }
    }
    last.current = positions
    return () => {
      if (observer) observer.disconnect()
    }
  }, [sequence])

  return (
    <div className="cards" ref={grid}>
      {children}
    </div>
  )
}
