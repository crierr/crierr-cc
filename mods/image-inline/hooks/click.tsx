import type { ClientModule } from 'claude-code'

/** A see-through region laid over a picture: a left click on it, let go on it too, posts to the hooks module. */
const Click: ClientModule = (_props, surface) => {
  const { Box } = surface.elements
  surface.onPointer(e => {
    if (e.type === 'up' && e.button === 'left' && e.x >= 0 && e.y >= 0 && e.x < surface.columns && e.y < surface.rows) surface.post('click')
  })
  return <Box />
}

export default Click
