# Lessons from the 3D scene

Short notes for the next person or agent who changes the scene, or makes one
for another project. Add a line when something surprised you.

## The picture

- Show roles, not boxes. The shape says what a part does (keeps, computes,
  routes), so a viewer reads the scene before the labels.
- Do not list settings. Let the viewer go into the part they care about, and
  split it further there. The next level belongs inside the cloud, not on a
  separate page.
- Keep the layout ball-shaped. A layout that fits one angle looks stretched
  from another, and a phone is tall. Look at 400x800 from several angles.
- One sentence per step. The movement carries the rest.
- One gesture, one meaning. A tap that sometimes describes and sometimes opens
  confuses people. Here a tap always comes closer.
- Keep looking and changing apart. Buttons that change the picture, next to the
  text about a cloud, looked like controls of FreeUnit itself.
- Compute the camera distance of an inside from its clouds. Sizes set by hand
  cut off the outer clouds on a phone.

- One crowded scene helps nobody. Keep the core small and make each further
  idea a layer that the viewer turns on.

- A canvas is silent for a screen reader and dead for a keyboard. Every cloud
  has a real button over it, so Tab, Enter and Escape walk the same way as a
  finger. Take hidden buttons out of the tab order, and move the focus along
  when the place changes.

## The facts

- Read the source before you draw an arrow. Reading corrected or settled:
  only the router talks to clients; the request stays in shared memory and only
  a short message goes through the queue; the main process writes the
  configuration to disk.
- The prototype loads the language module, and workers are its forks. It does
  not follow that it loads the application code: the Python and Wasm component
  modules do that in each worker, after the fork.
- Processes wake each other in different ways, and one picture must not mix
  them. Data stays in shared memory. A message through a socket is a bell. A
  signal comes from the kernel. Timers wake only their own thread. The scene
  gives each of them its own colour.
- Workers do not use epoll: libunit waits in poll(). epoll belongs to the event
  loop of the router and of the other core processes.
- Mark what is on master, in a pull request, in a branch or only planned, on
  the cloud itself. A plan drawn like a fact misleads people and agents.
- "Closed" in the manifest means that a broken version fails the check. It is
  about the model at one commit, not about the current code.
- Generate what can be generated (the trace, the checks) and test that the
  result is up to date. Captions stay handwritten, so check them against the
  module.

- An experiment that did not pay off is worth showing, with the number and with
  what is not known yet. "Measured" does not mean "better".
- The documentation and the source can disagree. The security guide says that
  the controller writes the configuration to disk; in the source it asks main to
  do it. The scene follows the source.

- Give a link the shape of what it carries. When all links look the same, a
  viewer cannot tell shared memory from an order.
- Ask of each fast thing where it is fast today. The older C module of Wasm is
  compiled in the prototype and its workers get the code with the fork; a
  component is compiled in every worker. Only the first one buds.
- A number in the picture needs a source that a reader can open. Without one,
  show the difference and no number.

## The agent

- Give an agent the place, the state of each part and the links to the source.
  Do not copy text by outside authors into the prompt: it can carry
  instructions.
- Tell it to check the current state first, and to ask before it pushes or
  comments.

## The code

- Test touches with a browser that presses like a person: short, slow, a bit
  shaky, twice. A "hold" gesture once took over every slow tap, and quick
  checks with a script did not notice. `tests/test_scene_touch.py` does this.
- One data file knows the project; the page does not. A new inside is data.
- The English text is the key of a translation, so a missing one still reads.
- The page keeps the viewer's own changes. A new field of a cloud must be copied
  into a saved scene, or a returning viewer does not get it.
- A cloud of a layer must not enter the viewer's saved picture: it would stay
  there after the layer is off.
- Each new language and each new layer makes the first row longer. Let it scroll
  in one line; a second line covers the clouds on a phone.
- Weak random numbers show up as bands and lumps in a cloud of points.
- Test nested zoom by address as well as by gesture, and test the way back.
- A viewer with a saved picture must get a new core cloud, but not one that the
  viewer deleted. So the picture keeps the list of clouds it knew.

## The gaps

- Read the scene against the table of contents of the documentation. TLS, the
  rights of the processes and the logs were missing, and nobody had noticed.
- When the documentation and the source disagree, follow the source, and report
  the page. Do not copy the older statement into a caption.
- Ask two readers who do not see each other. Both missed the way in, both found
  the shapes unexplained; only one checked the captions against the source line
  by line, and that one found three mistakes.
- A label with its state on a second line collides much less on a phone. Above
  a list, leave out a name that would land far from its cloud.
- One word, one meaning: "prototype" was a process and a stage at once.
