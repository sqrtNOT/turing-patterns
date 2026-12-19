"""Stand-in for `rembg`, which TripoSR imports but this tool doesn't use.

generate.py removes the plain background it asks FLUX for itself, so no extra
segmentation model has to be downloaded.
"""


def new_session(*_args, **_kwargs):
    raise RuntimeError("rembg is not installed; generate.py removes backgrounds itself")


def remove(*_args, **_kwargs):
    raise RuntimeError("rembg is not installed; generate.py removes backgrounds itself")
