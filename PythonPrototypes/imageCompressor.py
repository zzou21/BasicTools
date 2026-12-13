'''
Image compressor Python prototype
'''

from PIL import Image
import os

class imageCompressor:
    def __init__(self, inputDirectory, outputDirectory):
        self.inputDirectory = inputDirectory
        self.outputDirectory = outputDirectory

    def turnPngIntoJpeg(self):
        for oneImage in os.listdir(self.inputDirectory):
            if not oneImage.lower().endswith(".png"):
                continue

            newImageName = os.path.splitext(oneImage)[0] + ".jpeg"
            newFilePath = os.path.join(self.outputDirectory, newImageName)

            inputImagePath = os.path.join(self.inputDirectory, oneImage)

            with Image.open(inputImagePath) as originalImage:
                newImage = originalImage.convert("RGB")

                newImage.save(newFilePath)
            print(f"saved image {oneImage} into {newFilePath}")

    def imageResizer(self, targetWidth, targetHeight):
        for oneImage in os.listdir(self.inputDirectory):
            newImageName = "resized_" + oneImage
            newFilePath = os.path.join(self.outputDirectory, newImageName)
            inputImagePath = os.path.join(self.inputDirectory, oneImage)

            with Image.open(inputImagePath) as originalImage:
                width, height = originalImage.size
                print("Existing image size: ", width, height)
                resizedImage = originalImage.resize((targetWidth, targetHeight))
                resizedImage.save(newFilePath)

            print(f"saved resized image into {newFilePath}")
        
    def imageCompressor(self, quality=80, optimize=False):
        for oneImage in os.listdir(self.inputDirectory):
            if not oneImage.lower().endswith((".jpeg", ".jpg")):
                continue

            newImageName = "compressed_" + oneImage
            newFilePath = os.path.join(self.outputDirectory, newImageName)
            inputImagePath = os.path.join(self.inputDirectory, oneImage)
            print(f"input directory image: {inputImagePath}")

            originalSize = os.path.getsize(inputImagePath)

            with Image.open(inputImagePath) as originalImage:
                originalImage.save(newFilePath, optimize=optimize, quality=quality)

            compressedSize = os.path.getsize(newFilePath)

            print(f"original file size: {originalSize/1024 :.2f} kb or {originalSize/(1024*1024): .2f} mb")
            print(f"compressed file size: {compressedSize/1024: .2f} kb or {compressedSize/(1024*1024):.2f} mb")

            print(f"saved compressed image to {newFilePath}")
        

if __name__ == "__main__":
    inputDirectory = "/Users/Jerry/Desktop/BasicToolsProject/BasicToolsTestFiles/testjpeg"
    outputDirectory = "/Users/Jerry/Desktop/BasicToolsProject/BasicToolsTestFiles/testPhotoDestination"
    imageCompressorMachine = imageCompressor(inputDirectory, outputDirectory)

    imageCompressorMachine.imageCompressor()