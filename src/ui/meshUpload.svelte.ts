/**
 * Opening the user's own 3D model, from the file picker in the Space panel or
 * dropped on the view. The file is read here, in the browser; nothing is sent
 * anywhere.
 */
import { MESH_EXTENSIONS, MeshError, parseMesh } from '../sim/meshFormats';
import { selectDimension, settings, uploads } from '../state.svelte';

/** Large enough for detailed scans; anything bigger is unlikely to be a sensible upload. */
const MAX_FILE_BYTES = 64 * 1024 * 1024;

export const meshFile = $state({ loading: false, error: null as string | null });

/** For the file picker's `accept`. */
export const MESH_ACCEPT = MESH_EXTENSIONS.join(',');

export const isMeshFile = (name: string): boolean =>
  MESH_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));

/** Reads the model and runs the simulation inside it. */
export async function openMesh(file: File): Promise<void> {
  meshFile.error = null;
  if (!isMeshFile(file.name)) {
    meshFile.error = `${file.name} isn't a 3D model this can read. Use OBJ, STL, PLY or glTF (.glb).`;
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    meshFile.error = 'That file is over 64 MB. Try a simplified version of the mesh.';
    return;
  }
  meshFile.loading = true;
  try {
    const triangles = parseMesh(file.name, await file.arrayBuffer());
    uploads.mesh = { name: file.name, triangles };
    selectDimension('3d');
    settings.shape = 'mesh';
  } catch (e) {
    meshFile.error = e instanceof MeshError ? e.message : 'Could not read that file.';
  } finally {
    meshFile.loading = false;
  }
}
