import { ImageResponse } from 'next/og'

export const alt = 'Polema: a marketing team you talk to'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const markSquares = ['#f9b9c8', '#cbb6ef', '#ffe4a8', '#a7e3c9']

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '72px',
          background: '#fdf3e8',
          color: '#1e1b16',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              width: '56px',
              height: '56px',
              gap: '4px',
            }}
          >
            {markSquares.map((color) => (
              <div key={color} style={{ width: '26px', height: '26px', background: color }} />
            ))}
          </div>
          <div style={{ fontSize: '44px', fontWeight: 700, letterSpacing: '-0.02em' }}>Polema</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              fontSize: '76px',
              fontWeight: 700,
              lineHeight: 1.05,
              letterSpacing: '-0.03em',
            }}
          >
            A marketing team you talk to.
          </div>
          <div style={{ fontSize: '30px', color: '#6b6259' }}>
            A CMO answers. Specialists do the work.
          </div>
        </div>
        <div style={{ fontSize: '22px', color: '#6b6259' }}>polema.studio</div>
      </div>
    ),
    size,
  )
}
