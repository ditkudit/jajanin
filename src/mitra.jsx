import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Check } from 'lucide-react'
import { pages, pagePath } from './domain'
import { watchSession, api, Empty } from './common'
import { SwitchRole } from './market'
import { Merchant, Access, MitraBrand } from './merchant'
import '@fontsource-variable/nunito'
import '@fontsource-variable/plus-jakarta-sans'
import './style.css'
import './reports.css'
import './mitra.css'

function currentPath() {
  return pagePath(location.pathname) || '/mitra'
}

function Portal() {
  const [path, setPath] = useState(currentPath)
  const [data, setData] = useState(null)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const timer = useRef()
  const request = useRef(0)
  const section = pages[path].tab
  const refresh = async () => {
    const id = ++request.current
    const next = await api('mitra')
    if (id === request.current) {
      setData(next)
      setFailed(false)
    }
  }
  function notify(text) {
    clearTimeout(timer.current)
    setMessage(text)
    timer.current = setTimeout(() => setMessage(''), 3200)
  }
  function go(to) {
    if (to !== path) history.pushState(null, '', to)
    setPath(to)
    setMessage('')
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    refresh().catch(() => setFailed(true))
    const back = () => {
      setPath(currentPath())
      setMessage('')
    }
    window.addEventListener('popstate', back)
    const stop = watchSession()
    return () => {
      stop()
      window.removeEventListener('popstate', back)
    }
  }, [])
  useEffect(() => {
    if (!data?.owner) return
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') refresh().catch(() => {})
    }, 30000)
    return () => clearInterval(poll)
  }, [data?.owner?.id])
  useLayoutEffect(() => {
    document.title = (data?.owner ? section : 'Masuk') + ' | Jajanin Mitra'
    const root = document.documentElement
    root.dataset.kategori = data?.owner?.kind || 'Makanan'
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root)
      .getPropertyValue('--surface')
      .trim()
  }, [section, data?.owner?.kind])
  if (failed)
    return (
      <Empty title="Portal belum terhubung" text="Periksa koneksi dan coba lagi.">
        <button className="primary" onClick={() => location.reload()}>
          Coba lagi
        </button>
      </Empty>
    )
  if (!data)
    return (
      <div className="loading">
        <img width="56" src="/logo.svg" alt="Memuat Jajanin Mitra" />
      </div>
    )
  if (!data.owner)
    return (
      <main className="partnerLogin">
        <div className="loginTop spread">
          <MitraBrand />
          <a href="/" className="row">
            <ArrowLeft size={17} />
            Ke Jajanin
          </a>
        </div>
        <div className="loginLayout">
          <div className="loginStory">
            <h2>
              Kelola usahamu
              <br />
              di satu tempat.
            </h2>
            <p>Terima pesanan, atur katalog, dan pantau hasil jualanmu setiap hari.</p>
            <img src="/pasar.svg" alt="" />
          </div>
          {data.buyer ? (
            <section className="profilePage panel">
              <SwitchRole done={refresh} />
            </section>
          ) : (
            <Access data={data} done={refresh} />
          )}
        </div>
      </main>
    )
  return (
    <>
      <Merchant key={data.owner.id} {...{ data, section, go, notify, refresh }} />
      {message && (
        <div role="status" className="toast">
          <Check />
          {message}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<Portal />)
