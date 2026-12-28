# Music

`theme.mp3` is "Under the Grass", written for OpenAnt in 2026. The program
`theme.py` has every note of it and makes every sound, without any recordings.
To make it again (with numpy, scipy and ffmpeg):

    python theme.py theme.wav
    ffmpeg -i theme.wav -b:a 80k theme.mp3
