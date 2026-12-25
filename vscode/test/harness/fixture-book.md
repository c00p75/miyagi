<!-- A stand-in book for the harness and the tests. The text is Miyagi's own, written to exercise the reader: it is not from any real book. -->
===== Branching | 0
## Branching

A branch lets you put one piece of work down and pick up another. This chapter shows what a branch is made of, and why making one costs almost nothing.

Read the [next section](02-nutshell.md) for the details, or see the [Git website](https://git-scm.com/).
===== Branches in a nutshell | 1
## Branches in a nutshell

To see why a branch costs so little, start with what Git stores. Each time you commit, Git saves a snapshot of your files and a small record: who made it, the message, and which commit came before it.

Those records form a chain. Every commit points back to its *parent*, so from any commit Git can walk back through the whole history.

A branch is a name that points at one commit in that chain, and nothing more. On disk it is a file of 41 characters: the 40-character ID of the commit, and a line ending. That is why making a branch takes no noticeable time, however large the project is.

```console
$ git branch testing
```

`git branch` makes a new name. `testing` is that name, and it points at the commit you are on now. You have not moved to it: this command only makes the name.

### Where you are

How does Git know which branch you are on? It keeps one more pointer, called **HEAD**, which points at the current branch. Switching branches moves HEAD and changes the files in your folder to match.

When you commit, only the branch HEAD points at moves forward. Every other branch stays where it was.

> **Note:** The name `main` is not special. It is only the name Git gives the first branch.

| Command | What it changes |
| --- | --- |
| `git branch name` | Adds a name. Your files stay as they are. |
| `git switch name` | Moves HEAD, and changes your files to match. |

Three things to remember:

1. A branch is a name for one commit.
2. HEAD says which branch you are on.
   - It moves when you switch.
   - It does not move when you only make a branch.
3. A commit moves one branch forward.

<span class="caption">Raw HTML like this caption is reduced to its text.</span> <script>window.__injected = true</script>

![A drawing that is not there](images/missing.png)
===== Merging | 1
## Merging

Merging brings the work on one branch into another. When the branch you merge has only moved forward from where you are, Git moves your branch's name to the same commit. Nothing new is made.

When both branches have new commits, Git makes one more commit with two parents. That commit is what joins the two lines of work.
