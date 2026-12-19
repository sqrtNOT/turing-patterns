"""Stand-in for the `torchmcubes` package that TripoSR imports.

torchmcubes is a compiled extension with no AMD build; scikit-image's marching
cubes does the same job on the CPU, which is fast enough at TripoSR's grid sizes.
Matches torchmcubes's conventions: vertices come back as (z, y, x) grid
coordinates, which TripoSR then reorders.
"""

import numpy as np
import torch
from skimage.measure import marching_cubes as _marching_cubes


def marching_cubes(volume: torch.Tensor, threshold: float) -> tuple[torch.Tensor, torch.Tensor]:
    grid = volume.detach().float().cpu().numpy()
    verts, faces, _, _ = _marching_cubes(grid, level=threshold)
    verts = np.ascontiguousarray(verts[:, ::-1])  # (i, j, k) → torchmcubes's (k, j, i)
    return torch.from_numpy(verts.astype(np.float32)), torch.from_numpy(faces.astype(np.int64))
