'''
Python for file finder
'''

import os

def fileFinder(directoryToSearch, searchTerm):
    eligibleFilePaths = []

    #clean the search term
    searchTerm = searchTerm.lower().strip()

    with os.scandir(directoryToSearch) as directories:
        for oneItem in directories:
            if oneItem.name.startswith("."):
                continue
            if oneItem.is_file():
                if searchTerm in oneItem.name.lower():
                    eligibleFilePaths.append(os.path.join(directoryToSearch, oneItem))
            elif oneItem.is_dir():
                eligibleFilePaths.extend(fileFinder(os.path.join(directoryToSearch, oneItem), searchTerm))

    return sorted(eligibleFilePaths)

if __name__ == "__main__":
    directory = "/Users/Jerry/Desktop/DHproj-reading"
    searchTerm = "REsource"
    print(fileFinder(directory, searchTerm))
